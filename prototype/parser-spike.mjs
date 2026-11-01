#!/usr/bin/env node
// PROTOTYPE — throwaway spike for ticket #3 "Choose the parser technology".
// Not production code. Answers exactly one question: can a hand-written
// recursive-descent parser with a designed diagnostics core meet the bar
// (parse the real corpus, report multiple positioned errors, stay fast)?
//
// Run: node prototype/parser-spike.mjs
//      node prototype/parser-spike.mjs --file path/to/file.ward
//      node prototype/parser-spike.mjs --json
//      node prototype/parser-spike.mjs --bench

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures");

// ---------------------------------------------------------------------------
// Diagnostics core
// ---------------------------------------------------------------------------

class ParseError extends Error {
  constructor(pos, expected) {
    super(`parse error at ${pos}`);
    this.pos = pos;
    this.expected = expected;
  }
}

class HardError extends Error {
  constructor(diag) {
    super(diag.message);
    this.diag = diag;
  }
}

const VAR_START = /[A-Za-z_$]/;
const VAR_PART = /[A-Za-z0-9_$]/;
const DIGIT = /[0-9]/;

class Parser {
  constructor(source, filename = "<input>", options = {}) {
    this.src = source;
    this.filename = filename;
    this.pos = 0;
    this.semantic = options.semantic ?? false;
    this.diagnostics = [];
    this.furthest = { pos: -1, expected: new Set() };
    this.lineStarts = [0];
    for (let i = 0; i < source.length; i++) {
      if (source[i] === "\n") this.lineStarts.push(i + 1);
    }
  }

  // --- positions -----------------------------------------------------------

  loc(pos) {
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: pos - this.lineStarts[lo] + 1 };
  }

  lineText(line) {
    const start = this.lineStarts[line - 1] ?? 0;
    const end = this.lineStarts[line] ?? this.src.length;
    return this.src.slice(start, end).replace(/\r$/, "");
  }

  // --- failure tracking ----------------------------------------------------

  resetFurthest() {
    this.furthest = { pos: -1, expected: new Set() };
  }

  noteExpected(pos, expected) {
    if (pos > this.furthest.pos) {
      this.furthest = { pos, expected: new Set([expected]) };
    } else if (pos === this.furthest.pos) {
      this.furthest.expected.add(expected);
    }
  }

  fail(expected, pos = this.pos) {
    this.noteExpected(pos, expected);
    throw new ParseError(pos, expected);
  }

  hard(diag) {
    throw new HardError(diag);
  }

  // A semantic finding: the construct parsed, but the compiler rejects it.
  // Recorded and parsing continues, so one run reports every finding.
  report(diag) {
    this.diagnostics.push(diag);
  }

  // --- trivia --------------------------------------------------------------

  skipTrivia() {
    const s = this.src;
    while (this.pos < s.length) {
      const c = s[this.pos];
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v") {
        this.pos++;
        continue;
      }
      if (c === "/" && s[this.pos + 1] === "/") {
        this.pos += 2;
        while (this.pos < s.length && s[this.pos] !== "\n" && s[this.pos] !== "\r") this.pos++;
        continue;
      }
      break;
    }
  }

  peekChar() {
    this.skipTrivia();
    return this.src[this.pos];
  }

  eat(str) {
    this.skipTrivia();
    if (this.src.startsWith(str, this.pos)) {
      this.pos += str.length;
      return true;
    }
    return false;
  }

  expect(str) {
    if (!this.eat(str)) this.fail("`" + str + "`");
  }

  atKeyword(kw) {
    this.skipTrivia();
    if (!this.src.startsWith(kw, this.pos)) return false;
    const next = this.src[this.pos + kw.length];
    return next === undefined || !VAR_PART.test(next);
  }

  eatKeyword(kw) {
    if (this.atKeyword(kw)) {
      this.pos += kw.length;
      return true;
    }
    return false;
  }

  expectKeyword(kw) {
    if (!this.eatKeyword(kw)) this.fail("`" + kw + "`");
  }

  // --- terminals -----------------------------------------------------------

  parseVarName(what = "identifier") {
    this.skipTrivia();
    const start = this.pos;
    const c = this.src[this.pos];
    if (c === undefined || !VAR_START.test(c)) this.fail(what);
    this.pos++;
    while (this.pos < this.src.length && VAR_PART.test(this.src[this.pos])) this.pos++;
    return this.src.slice(start, this.pos);
  }

  parseNatural() {
    this.skipTrivia();
    const start = this.pos;
    while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
    if (this.pos === start) this.fail("number");
    return Number(this.src.slice(start, this.pos));
  }

  parseString() {
    this.skipTrivia();
    const start = this.pos;
    const quote = this.src[this.pos];
    if (quote !== '"' && quote !== "'") this.fail("string");
    this.pos++;
    while (this.pos < this.src.length) {
      const c = this.src[this.pos];
      if (c === "\\") {
        this.pos += 2;
        continue;
      }
      if (c === quote) {
        this.pos++;
        return this.src.slice(start, this.pos);
      }
      this.pos++;
    }
    this.hard({
      code: "unterminated-string",
      message: "unterminated string",
      start,
      end: this.pos,
    });
  }

  // --- expressions ---------------------------------------------------------

  parseExpr() {
    return this.parseTernary();
  }

  parseTernary() {
    const start = this.pos;
    const cond = this.parseBinary();
    if (this.eat("?")) {
      const thenExpr = this.parseTernary();
      this.expect(":");
      const elseExpr = this.parseTernary();
      return this.node("ternary", start, { cond, thenExpr, elseExpr });
    }
    return cond;
  }

  parseBinary() {
    const start = this.pos;
    const left = this.parseIndexed();
    this.checkBaddies();
    const op = this.peekBinaryOp();
    if (!op) return left;
    this.pos += op.length;
    const right = this.parseBinary();
    return this.node("binary", start, { op, left, right });
  }

  peekBinaryOp() {
    this.skipTrivia();
    // Compound operators before their prefixes; keywords need boundaries.
    for (const op of [">=", "<=", "!=", "==", "||", "&&", "+", "-", "*", "/", ".", "%", ">", "<"]) {
      if (this.src.startsWith(op, this.pos)) return op;
    }
    for (const kw of ["is", "in"]) {
      if (this.atKeyword(kw)) return kw;
    }
    return null;
  }

  parseIndexed() {
    const start = this.pos;
    const object = this.parseAtom();
    if (this.eat("[")) {
      const index = this.parseExpr();
      let rangeEnd = null;
      if (this.eat(":")) rangeEnd = this.parseExpr();
      this.expect("]");
      return this.node("indexed", start, { object, index, rangeEnd });
    }
    return object;
  }

  parseAtom() {
    this.skipTrivia();
    const start = this.pos;
    this.checkBaddies();
    const c = this.src[this.pos];

    if (c === "{") return this.parseMapLiteral();
    if (c === "[") return this.parseListLiteral();
    if (c === "/") return this.parsePathLiteral();
    if (c === "-" || c === "+" || c === "!") {
      this.pos++;
      const operand = this.parseTernary();
      return this.node("unary", start, { op: c, operand });
    }
    if (c === "(") {
      this.pos++;
      const inner = this.parseExpr();
      this.expect(")");
      return this.node("group", start, { inner });
    }
    if (c === '"' || c === "'") {
      const raw = this.parseString();
      return this.node("string", start, { raw });
    }
    if (c !== undefined && DIGIT.test(c)) return this.parseNumber();
    if (this.eatKeyword("true")) return this.node("bool", start, { value: true });
    if (this.eatKeyword("false")) return this.node("bool", start, { value: false });
    if (this.eatKeyword("null")) return this.node("null", start, {});
    if (c !== undefined && VAR_START.test(c)) return this.parseVarOrCall();
    this.fail("expression");
  }

  parseVarOrCall() {
    const start = this.pos;
    const parts = [this.parseVarName("identifier")];
    while (true) {
      this.skipTrivia();
      if (this.src[this.pos] !== ".") break;
      const save = this.pos;
      this.pos++;
      this.skipTrivia();
      if (this.pos >= this.src.length || !VAR_START.test(this.src[this.pos])) {
        this.pos = save;
        break;
      }
      parts.push(this.parseVarName("identifier"));
    }
    if (this.eat("(")) {
      const args = [];
      this.skipTrivia();
      if (this.src[this.pos] !== ")") {
        args.push(this.parseExpr());
        while (this.eat(",")) args.push(this.parseExpr());
      }
      this.expect(")");
      return this.node("call", start, { name: parts.join("."), args });
    }
    return this.node("var", start, { name: parts.join(".") });
  }

  parseNumber() {
    const start = this.pos;
    while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
    this.skipTrivia();
    if (this.src[this.pos] === ".") {
      const save = this.pos;
      this.pos++;
      this.skipTrivia();
      if (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) {
        while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
      } else {
        this.pos = save;
      }
    }
    return this.node("number", start, { raw: this.src.slice(start, this.pos) });
  }

  parseListLiteral() {
    const start = this.pos;
    this.expect("[");
    const items = [];
    this.skipTrivia();
    if (this.src[this.pos] !== "]") {
      items.push(this.parseExpr());
      while (this.eat(",")) items.push(this.parseExpr());
    }
    this.expect("]");
    return this.node("list", start, { items });
  }

  parseMapLiteral() {
    const start = this.pos;
    this.expect("{");
    const entries = [];
    this.skipTrivia();
    if (this.src[this.pos] !== "}") {
      entries.push(this.parseMapEntry());
      while (this.eat(",")) entries.push(this.parseMapEntry());
    }
    this.expect("}");
    return this.node("map", start, { entries });
  }

  parseMapEntry() {
    this.skipTrivia();
    let key;
    if (this.src[this.pos] === '"' || this.src[this.pos] === "'") {
      key = this.parseString();
    } else {
      const start = this.pos;
      while (this.pos < this.src.length && /[A-Za-z0-9_]/.test(this.src[this.pos])) this.pos++;
      if (this.pos === start) this.fail("map key");
      key = this.src.slice(start, this.pos);
    }
    this.expect(":");
    return { key, value: this.parseExpr() };
  }

  parsePathLiteral() {
    const start = this.pos;
    this.expect("/");
    const parts = [this.parsePathLiteralPart()];
    while (true) {
      this.skipTrivia();
      if (this.src[this.pos] !== "/") break;
      this.pos++;
      parts.push(this.parsePathLiteralPart());
    }
    return this.node("path", start, { parts });
  }

  parsePathLiteralPart() {
    this.skipTrivia();
    if (this.src[this.pos] === "$" && this.src[this.pos + 1] === "(") {
      this.pos += 2;
      const expr = this.parseExpr();
      this.expect(")");
      return { kind: "expr", expr };
    }
    const start = this.pos;
    while (this.pos < this.src.length && /[A-Za-z0-9_-]/.test(this.src[this.pos])) this.pos++;
    if (this.pos === start) this.fail("path segment");
    return { kind: "literal", value: this.src.slice(start, this.pos) };
  }

  checkBaddies() {
    this.skipTrivia();
    for (const b of ["===", "++", "--", "**", "#", "~"]) {
      if (this.src.startsWith(b, this.pos)) {
        this.hard({
          code: "forbidden-symbol",
          message: "symbol `" + b + "` not allowed",
          start: this.pos,
          end: this.pos + b.length,
        });
      }
    }
  }

  // --- types ---------------------------------------------------------------

  parseTypeUnion() {
    const refs = [this.parseTypeRef()];
    while (this.eat("|")) refs.push(this.parseTypeRef());
    return refs;
  }

  parseTypeRef() {
    const start = this.pos;
    let ref;
    if (this.peekChar() === "(") ref = this.parseGroupedType();
    else ref = this.parseAtomType();

    if (this.eat("[")) {
      let size = null;
      this.skipTrivia();
      if (DIGIT.test(this.src[this.pos] ?? "")) size = this.parseNatural();
      this.expect("]");
      if (size !== null && (size < 1 || size > 12)) {
        this.report({
          code: "list-size",
          message: "explicit list size must be between 1 and 12",
          start,
          end: this.pos,
        });
      }
      ref = { kind: "list", ref, size, start, end: this.pos };
    }

    this.checkNumberBan(ref, start);
    return ref;
  }

  parseGroupedType() {
    const start = this.pos;
    this.expect("(");
    const refs = [this.parseTypeRef()];
    while (this.eat("|")) refs.push(this.parseTypeRef());
    this.expect(")");
    return { kind: "grouped", refs, start, end: this.pos };
  }

  parseAtomType() {
    this.skipTrivia();
    const start = this.pos;
    const c = this.src[this.pos];

    if (this.eatKeyword("true")) return { kind: "literal", value: "true", start, end: this.pos };
    if (this.eatKeyword("false")) return { kind: "literal", value: "false", start, end: this.pos };
    if (c === '"' || c === "'") {
      const raw = this.parseString();
      return { kind: "literal", value: raw, start, end: this.pos };
    }
    if (c === "-" || (c !== undefined && DIGIT.test(c))) {
      const raw = this.parseTypeNumber();
      return { kind: "literal", value: raw, start, end: this.pos };
    }
    if (c === "{") return this.parseInlineTypeDef();
    if (c === "[") return this.parseTupleType();
    if (c !== undefined && VAR_START.test(c)) {
      const name = this.parseVarName("type name");
      return { kind: "name", name, start, end: this.pos };
    }
    this.fail("type");
  }

  parseTypeNumber() {
    const start = this.pos;
    this.eat("-");
    this.skipTrivia();
    const before = this.pos;
    while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
    if (this.pos === before) this.fail("number");
    if (this.src[this.pos] === ".") {
      const save = this.pos;
      this.pos++;
      const digitsStart = this.pos;
      while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
      if (this.pos === digitsStart) this.pos = save;
    }
    return this.src.slice(start, this.pos);
  }

  parseTupleType() {
    const start = this.pos;
    this.expect("[");
    const items = [];
    this.skipTrivia();
    if (this.src[this.pos] !== "]") {
      items.push(this.parseTupleItem());
      while (this.eat(",")) items.push(this.parseTupleItem());
    }
    this.expect("]");
    if (items.length === 0) {
      this.report({
        code: "empty-tuple",
        message: "tuples must contain at least one item",
        start,
        end: this.pos,
      });
    }
    return { kind: "tuple", items, start, end: this.pos };
  }

  parseTupleItem() {
    const refs = this.parseTypeUnion();
    const optional = this.eat("?");
    return { refs, optional };
  }

  parseInlineTypeDef() {
    const start = this.pos;
    this.expect("{");
    const fields = [];
    const validations = [];
    while (true) {
      this.skipTrivia();
      if (this.pos >= this.src.length) this.fail("`}`");
      if (this.src[this.pos] === "}") {
        this.pos++;
        break;
      }
      this.resetFurthest();
      const itemStart = this.pos;
      try {
        if (this.atKeyword("allow") && this.isValidationStart()) {
          validations.push(this.parseValidation());
        } else {
          fields.push(this.parseField());
        }
        this.eat(",");
      } catch (e) {
        this.recordError(e, itemStart);
        this.recoverTypeBody(itemStart);
      }
    }
    return { kind: "inline", fields, validations, start, end: this.pos };
  }

  isValidationStart() {
    const save = this.pos;
    try {
      this.skipTrivia();
      if (!this.eatKeyword("allow")) return false;
      this.skipTrivia();
      const word = this.parseVarName("validation method");
      return ["create", "update", "delete", "write"].includes(word);
    } catch {
      return false;
    } finally {
      this.pos = save;
    }
  }

  parseField() {
    const start = this.pos;
    this.eatKeyword("readonly");
    const name = this.parseFieldName();
    const optional = this.eat("?");
    this.expect(":");
    this.eatKeyword("const");
    const refs = this.parseTypeUnion();
    return { kind: "field", name, optional, refs, start, end: this.pos };
  }

  parseFieldName() {
    this.skipTrivia();
    const c = this.src[this.pos];
    if (c === '"' || c === "'") {
      const raw = this.parseString();
      const name = raw.slice(1, -1);
      if (name.includes("/")) {
        this.report({
          code: "illegal-field-name",
          message: "field `" + name + "` contains illegal character '/'",
          start: this.pos - raw.length,
          end: this.pos,
        });
      }
      if (![...name].some((ch) => ch !== ".")) {
        this.report({
          code: "illegal-field-name",
          message: "field `" + name + "` cannot consist entirely of periods",
          start: this.pos - raw.length,
          end: this.pos,
        });
      }
      if (name.length > 3 && name.startsWith("__") && name.endsWith("__")) {
        this.report({
          code: "illegal-field-name",
          message: "field `" + name + "` cannot match __.*__",
          start: this.pos - raw.length,
          end: this.pos,
        });
      }
      return raw;
    }
    return this.parseVarName("field name");
  }

  parseValidation() {
    const start = this.pos;
    this.expectKeyword("allow");
    const methods = [this.parseVarName("validation method")];
    while (this.eat(",")) methods.push(this.parseVarName("validation method"));
    for (const m of methods) {
      if (!["create", "update", "delete", "write"].includes(m)) {
        this.report({
          code: "invalid-validation-method",
          message: "invalid validation method `" + m + "` (expected create, update, delete, or write)",
          start,
          end: this.pos,
        });
      }
    }
    this.expect(":");
    this.eatKeyword("if");
    const body = this.parseExpr();
    return { kind: "validation", methods, body, start, end: this.pos };
  }

  checkNumberBan(ref, start) {
    const names = [];
    const walk = (r) => {
      if (!r) return;
      if (r.kind === "name") names.push(r.name);
      else if (r.kind === "list") walk(r.ref);
      else if (r.kind === "grouped") for (const x of r.refs) walk(x);
      else if (r.kind === "tuple") for (const item of r.items) for (const x of item.refs) walk(x);
    };
    walk(ref);
    if (names.includes("number")) {
      this.report({
        code: "number-banned",
        message: "type `number` is disallowed to avoid a common source of confusion",
        start,
        end: this.pos,
      });
    }
  }

  // --- top level -----------------------------------------------------------

  parseFile() {
    const declarations = [];
    this.skipTrivia();
    while (this.pos < this.src.length) {
      this.resetFurthest();
      const start = this.pos;
      try {
        declarations.push(this.parseTopLevel());
      } catch (e) {
        this.recordError(e, start);
        this.recoverTopLevel(start);
      }
      this.skipTrivia();
      if (this.pos === start) this.pos++;
    }
    return { declarations, diagnostics: this.diagnostics };
  }

  parseTopLevel() {
    this.skipTrivia();
    const start = this.pos;

    // Option variable: IDENT = value. Checked first, mirroring upstream.
    if (this.looksLikeOptionVar()) return this.parseOptionVar();

    if (this.eatKeyword("type")) return this.parseTypeAfterKeyword(start);
    if (this.eatKeyword("function")) return this.parseFuncAfterKeyword(start);
    if (this.eatKeyword("match")) return this.parseMatchAfterKeyword(start);

    this.fail("top-level declaration (`type`, `function`, `match`, or `name = value`)");
  }

  looksLikeOptionVar() {
    const save = this.pos;
    try {
      this.skipTrivia();
      if (!VAR_START.test(this.src[this.pos] ?? "")) return false;
      this.parseVarName();
      this.skipTrivia();
      return this.src[this.pos] === "=";
    } catch {
      return false;
    } finally {
      this.pos = save;
    }
  }

  parseOptionVar() {
    const start = this.pos;
    const name = this.parseVarName("option name");
    this.expect("=");
    this.skipTrivia();
    let value;
    if (this.src[this.pos] === '"' || this.src[this.pos] === "'") value = this.parseString();
    else {
      const digitsStart = this.pos;
      while (this.pos < this.src.length && DIGIT.test(this.src[this.pos])) this.pos++;
      if (this.pos === digitsStart) this.fail("string or number");
      value = this.src.slice(digitsStart, this.pos);
    }
    this.eat(";");
    return { kind: "option", name, value, start, end: this.pos };
  }

  parseTypeAfterKeyword(start) {
    const name = this.parseVarName("type name");
    this.expect("=");
    const refs = this.parseTypeUnion();
    this.eat(";");
    return { kind: "type", name, refs, start, end: this.pos };
  }

  parseFuncAfterKeyword(start) {
    const name = this.parseVarName("function name");
    this.expect("(");
    const params = [];
    this.skipTrivia();
    if (this.src[this.pos] !== ")") {
      params.push(this.parseVarName("parameter"));
      while (this.eat(",")) params.push(this.parseVarName("parameter"));
    }
    this.expect(")");
    this.expect("{");
    const lets = [];
    while (this.eatKeyword("let")) {
      const letName = this.parseVarName("variable name");
      this.expect("=");
      const value = this.parseExpr();
      this.eat(";");
      lets.push({ name: letName, value });
    }
    let body = null;
    if (this.eatKeyword("return")) {
      body = this.parseExpr();
    } else {
      this.skipTrivia();
      if (this.src[this.pos] !== "}") body = this.parseExpr();
    }
    this.eat(";");
    this.expect("}");
    if (!body) {
      this.report({
        code: "empty-function",
        message: "function `" + name + "` is missing a body",
        start,
        end: this.pos,
      });
    }
    return { kind: "function", name, params, lets, body, start, end: this.pos };
  }

  parseMatchAfterKeyword(start) {
    this.eat("/");
    const parts = [this.parsePathPart()];
    while (true) {
      this.skipTrivia();
      if (this.src[this.pos] !== "/") break;
      this.pos++;
      parts.push(this.parsePathPart());
    }
    let typeRefs = [];
    if (this.eatKeyword("is")) typeRefs = this.parseTypeUnion();
    this.expect("{");
    const body = [];
    while (true) {
      this.skipTrivia();
      if (this.pos >= this.src.length) this.fail("`}`");
      if (this.src[this.pos] === "}") {
        this.pos++;
        break;
      }
      this.resetFurthest();
      const itemStart = this.pos;
      try {
        if (this.eatKeyword("allow")) body.push(this.parseDirectiveAfterKeyword(itemStart));
        else if (this.eatKeyword("function")) body.push(this.parseFuncAfterKeyword(itemStart));
        else if (this.eatKeyword("match")) body.push(this.parseMatchAfterKeyword(itemStart));
        else this.fail("`allow`, `function`, `match`, or `}`");
      } catch (e) {
        this.recordError(e, itemStart);
        this.recoverBlock(itemStart);
      }
    }
    return { kind: "match", parts, typeRefs, body, start, end: this.pos };
  }

  parsePathPart() {
    this.skipTrivia();
    const start = this.pos;
    if (this.src[this.pos] === "{") {
      this.pos++;
      const name = this.parseVarName("path variable");
      if (this.eat("=**")) {
        this.expect("}");
        return { kind: "wild", name, start, end: this.pos };
      }
      this.expect("}");
      return { kind: "var", name, start, end: this.pos };
    }
    const c = this.src[this.pos];
    if (c === undefined || !/[A-Za-z0-9_$]/.test(c)) this.fail("path segment");
    this.pos++;
    while (this.pos < this.src.length && /[A-Za-z0-9_$:-]/.test(this.src[this.pos])) this.pos++;
    return { kind: "static", value: this.src.slice(start, this.pos), start, end: this.pos };
  }

  parseDirectiveAfterKeyword(start) {
    const ops = [this.parseVarName("operation")];
    while (this.eat(",")) ops.push(this.parseVarName("operation"));
    for (const op of ops) {
      if (!["read", "get", "list", "write", "create", "update", "delete"].includes(op)) {
        this.report({
          code: "invalid-operation",
          message: "unknown operation `" + op + "`",
          start,
          end: this.pos,
        });
      }
    }
    let condition = null;
    if (this.eat(":")) {
      this.eatKeyword("if");
      condition = this.parseExpr();
    }
    this.eat(";");
    if (this.semantic && ops.includes("read") && ops.some((o) => ["write", "create", "update", "delete"].includes(o))) {
      this.report({
        code: "read-write-directive",
        message:
          "read and write operations cannot share one `allow` directive (upstream bug #37); split them",
        start,
        end: this.pos,
      });
    }
    return { kind: "directive", ops, condition, start, end: this.pos };
  }

  // --- recovery ------------------------------------------------------------

  recordError(e, fallbackStart) {
    if (e instanceof HardError) {
      this.diagnostics.push(e.diag);
      return;
    }
    if (e instanceof ParseError) {
      const f = this.furthest;
      let pos = f.pos;
      if (pos < fallbackStart) pos = fallbackStart;
      if (pos < 0) pos = fallbackStart;
      const expected = [...f.expected];
      const found = this.describeToken(pos);
      const fmt = (x) => (x.startsWith("`") || !/^[A-Za-z0-9_$]+$/.test(x) ? x : "`" + x + "`");
      this.diagnostics.push({
        code: "unexpected-token",
        message: expected.length
          ? "expected " + expected.map(fmt).join(expected.length > 2 ? ", " : " or ") + " but found " + found
          : "unexpected " + found,
        start: pos,
        end: Math.max(pos + 1, pos + (found.startsWith("`") ? found.length - 2 : 0)),
        expected,
        found,
      });
      return;
    }
    throw e;
  }

  describeToken(pos) {
    let i = pos;
    while (i < this.src.length && /\s/.test(this.src[i])) i++;
    if (i >= this.src.length) return "end of file";
    const c = this.src[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < this.src.length && this.src[j] !== c) j++;
      return "`" + this.src.slice(i, Math.min(j + 1, i + 24)) + "`";
    }
    if (VAR_START.test(c)) {
      let j = i + 1;
      while (j < this.src.length && VAR_PART.test(this.src[j])) j++;
      return "`" + this.src.slice(i, j) + "`";
    }
    if (DIGIT.test(c)) {
      let j = i + 1;
      while (j < this.src.length && /[0-9.]/.test(this.src[j])) j++;
      return "`" + this.src.slice(i, j) + "`";
    }
    return "`" + this.src.slice(i, i + 3).trim() + "`";
  }

  recoverTopLevel(start) {
    let i = Math.max(this.pos, start + 1);
    // The failure may sit at the end of the previous declaration, with the
    // next one already under the cursor. Stop there instead of skipping it.
    const next = this.skipTriviaFrom(i);
    if (next > start && this.isTopLevelStart(next)) {
      this.pos = next;
      return;
    }
    let depth = 0;
    while (i < this.src.length) {
      const c = this.src[i];
      if (c === "{") depth++;
      else if (c === "}") {
        depth = Math.max(0, depth - 1);
        if (depth === 0) {
          i++;
          break;
        }
      } else if (c === "\n" && depth === 0) {
        const j = this.skipTriviaFrom(i + 1);
        if (this.isTopLevelStart(j)) {
          i = j;
          break;
        }
      }
      i++;
    }
    this.pos = Math.min(i, this.src.length);
  }

  skipTriviaFrom(pos) {
    let i = pos;
    while (i < this.src.length) {
      const c = this.src[i];
      if (/\s/.test(c)) {
        i++;
        continue;
      }
      if (c === "/" && this.src[i + 1] === "/") {
        i += 2;
        while (i < this.src.length && this.src[i] !== "\n" && this.src[i] !== "\r") i++;
        continue;
      }
      break;
    }
    return i;
  }

  isTopLevelStart(pos) {
    for (const kw of ["type", "function", "match"]) {
      if (this.src.startsWith(kw, pos)) {
        const next = this.src[pos + kw.length];
        if (next === undefined || !VAR_PART.test(next)) return true;
      }
    }
    if (VAR_START.test(this.src[pos] ?? "")) {
      let j = pos + 1;
      while (j < this.src.length && VAR_PART.test(this.src[j])) j++;
      const k = this.skipTriviaFrom(j);
      return this.src[k] === "=";
    }
    return false;
  }

  recoverBlock(start) {
    let i = Math.max(this.pos, start + 1);
    let depth = 0;
    while (i < this.src.length) {
      const c = this.src[i];
      if (c === "{") depth++;
      else if (c === "}") {
        if (depth === 0) break;
        depth--;
      } else if (c === ";" && depth === 0) {
        i++;
        break;
      }
      i++;
    }
    this.pos = Math.min(i, this.src.length);
  }

  recoverTypeBody(start) {
    let i = Math.max(this.pos, start + 1);
    let depth = 0;
    while (i < this.src.length) {
      const c = this.src[i];
      if (c === "{") depth++;
      else if (c === "}") {
        if (depth === 0) break;
        depth--;
      } else if (c === "," && depth === 0) {
        i++;
        break;
      }
      i++;
    }
    this.pos = Math.min(i, this.src.length);
  }

  // --- node helper ---------------------------------------------------------

  node(kind, start, props) {
    return { kind, start, end: this.pos, ...props };
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderDiagnostic(parser, d) {
  const { line, column } = parser.loc(d.start);
  const text = parser.lineText(line);
  const width = Math.max(1, Math.min(d.end - d.start, Math.max(1, text.length - column + 1)));
  const gutter = String(line).padStart(4, " ");
  return [
    `error[${d.code}]: ${d.message}`,
    `  --> ${parser.filename}:${line}:${column}`,
    `   ${gutter} | ${text}`,
    `   ${" ".repeat(4)} | ${" ".repeat(column - 1)}${"^".repeat(width)}`,
  ].join("\n");
}

function summarize(declarations) {
  const counts = { option: 0, type: 0, function: 0, match: 0 };
  let directives = 0;
  const walk = (d) => {
    counts[d.kind] = (counts[d.kind] ?? 0) + 1;
    if (d.kind === "match") {
      for (const item of d.body) {
        if (item.kind === "directive") directives++;
        walk(item);
      }
    }
  };
  for (const d of declarations) walk(d);
  return { ...counts, directives };
}

function parseSource(source, filename = "<input>", options = {}) {
  const parser = new Parser(source, filename, options);
  const { declarations } = parser.parseFile();
  return { declarations, diagnostics: parser.diagnostics, parser };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function runCase(label, source, filename, options = {}) {
  const started = performance.now();
  const { declarations, diagnostics, parser } = parseSource(source, filename, options);
  const elapsed = performance.now() - started;
  const summary = summarize(declarations);
  console.log(`\n${"=".repeat(78)}\n${label}  (${source.length} chars, ${elapsed.toFixed(2)} ms)`);
  console.log(
    `parsed: ${summary.option} options, ${summary.type} types, ${summary.function} functions, ${summary.match} matches, ${summary.directives} directives`,
  );
  console.log(`diagnostics: ${diagnostics.length}`);
  for (const d of diagnostics) console.log("\n" + renderDiagnostic(parser, d));
  return { label, elapsed, summary, diagnostics: diagnostics.length };
}

function bench(source, filename, iterations = 20) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const started = performance.now();
    parseSource(source, filename);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  const min = times[0];
  const median = times[Math.floor(times.length / 2)];
  const max = times[times.length - 1];
  console.log(
    `bench ${basename(filename)}: ${iterations} runs — min ${min.toFixed(2)} ms, median ${median.toFixed(2)} ms, max ${max.toFixed(2)} ms`,
  );
}

function runCorpus() {
  const dirs = [join(FIXTURES, "examples"), join(FIXTURES, "integration")];
  let files = 0;
  let clean = 0;
  let totalMs = 0;
  const failures = [];
  for (const dir of dirs) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".ward")).sort()) {
      const source = readFileSync(join(dir, name), "utf8");
      const started = performance.now();
      const { diagnostics } = parseSource(source, name);
      const ms = performance.now() - started;
      files++;
      totalMs += ms;
      if (diagnostics.length === 0) clean++;
      else failures.push({ name, diagnostics: diagnostics.length });
    }
  }
  console.log(`\n${"=".repeat(78)}`);
  console.log(`corpus: ${clean}/${files} files parsed clean in ${totalMs.toFixed(1)} ms total`);
  for (const f of failures) console.log(`  FAIL ${f.name}: ${f.diagnostics} diagnostics`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--json")) {
    const file = args[args.indexOf("--file") + 1];
    const source = file ? readFileSync(file, "utf8") : readFileSync(join(FIXTURES, "complete.ward"), "utf8");
    const { declarations, diagnostics, parser } = parseSource(source, file ?? "complete.ward", {
      semantic: args.includes("--semantic"),
    });
    console.log(JSON.stringify({ declarations, diagnostics, summary: summarize(declarations) }, null, 2));
    return;
  }

  const fileIndex = args.indexOf("--file");
  if (fileIndex !== -1) {
    const file = args[fileIndex + 1];
    runCase(basename(file), readFileSync(file, "utf8"), file, { semantic: args.includes("--semantic") });
    return;
  }

  const complete = readFileSync(join(FIXTURES, "complete.ward"), "utf8");
  const simple = readFileSync(join(FIXTURES, "simple.ward"), "utf8");
  const broken = readFileSync(join(FIXTURES, "broken.ward"), "utf8");
  const wrapper = readFileSync(join(FIXTURES, "wrapper.ward"), "utf8");
  const quirks = readFileSync(join(FIXTURES, "quirks.ward"), "utf8");
  const smoke = readFileSync(join(FIXTURES, "smoke-test.ward"), "utf8");

  runCase("complete.ward — every top-level construct", complete, "complete.ward");
  runCase("simple.ward — small happy path", simple, "simple.ward");
  runCase("quirks.ward — char-level acceptance quirks", quirks, "quirks.ward");
  runCase("broken.ward — parse + semantic errors, one run", broken, "broken.ward", { semantic: true });
  runCase("wrapper.ward — hand-written Firestore wrapper", wrapper, "wrapper.ward");
  runCase("smoke-test.ward — 74 KB real-world corpus", smoke, "smoke-test.ward");

  runCorpus();

  if (args.includes("--bench")) {
    console.log("");
    bench(smoke, "smoke-test.ward");
  }
}

main();
