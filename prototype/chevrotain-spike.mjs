#!/usr/bin/env node
// PROTOTYPE — throwaway Chevrotain spike for ticket #3 "Choose the parser technology".
// The comparison half of the spike: same grammar surface, same corpus, same
// diagnostic cases as prototype/parser-spike.mjs, built on Chevrotain 13.
//
// Run: node prototype/chevrotain-spike.mjs
//      node prototype/chevrotain-spike.mjs --file path/to/file.ward
//      node prototype/chevrotain-spike.mjs --bench

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createToken, Lexer, EmbeddedActionsParser, tokenMatcher, EOF } from "chevrotain";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures");

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

const WhiteSpace = createToken({
  name: "WhiteSpace",
  pattern: /\s+/,
  group: Lexer.SKIPPED,
});
const LineComment = createToken({
  name: "LineComment",
  pattern: /\/\/[^\n\r]*/,
  group: Lexer.SKIPPED,
});

// Path segments are sequences of adjacent tokens, not single tokens: the
// lexer cannot know it is inside a path. Categories let the parser consume
// "one character of a path segment" without a lexer state.
const PathChar = createToken({ name: "PathChar", pattern: Lexer.NA });
const PathLitChar = createToken({ name: "PathLitChar", pattern: Lexer.NA });
// Keywords are contextual in .ward: `type`, `match`, `if`, ... are valid
// property names, field names, and path segments. `Word` lets identifier
// positions accept them without reserving the words globally.
const Word = createToken({ name: "Word", pattern: Lexer.NA });

const Identifier = createToken({
  name: "Identifier",
  pattern: /[A-Za-z_][A-Za-z0-9_]*/,
  categories: [PathChar, PathLitChar, Word],
});
const NumberLiteral = createToken({
  name: "NumberLiteral",
  pattern: /\d+(?:\.\d+)?/,
  categories: [PathChar, PathLitChar],
});
const StringLiteral = createToken({
  name: "StringLiteral",
  pattern: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/,
});

const BadSymbol = createToken({ name: "BadSymbol", pattern: /===|\+\+|--|\*\*|#|~/ });

const kw = (name, pattern) =>
  createToken({ name, pattern, longer_alt: Identifier, categories: [PathChar, PathLitChar, Word] });

const Type = kw("Type", /type/);
const FunctionKw = kw("FunctionKw", /function/);
const Match = kw("Match", /match/);
const Allow = kw("Allow", /allow/);
const Readonly = kw("Readonly", /readonly/);
const Const = kw("Const", /const/);
const Let = kw("Let", /let/);
const Return = kw("Return", /return/);
const If = kw("If", /if/);
const Is = kw("Is", /is/);
const In = kw("In", /in/);
// Literals stay out of `Word`: `true`/`false`/`null` must be distinguishable
// from an identifier at the first token. (Upstream also allows them as
// property names; that edge is a token-model deviation.)
const True = createToken({
  name: "True",
  pattern: /true/,
  longer_alt: Identifier,
  categories: [PathChar, PathLitChar],
});
const False = createToken({
  name: "False",
  pattern: /false/,
  longer_alt: Identifier,
  categories: [PathChar, PathLitChar],
});
const Null = createToken({
  name: "Null",
  pattern: /null/,
  longer_alt: Identifier,
  categories: [PathChar, PathLitChar],
});
const LBrace = createToken({ name: "LBrace", pattern: /\{/ });
const RBrace = createToken({ name: "RBrace", pattern: /\}/ });
const LBracket = createToken({ name: "LBracket", pattern: /\[/ });
const RBracket = createToken({ name: "RBracket", pattern: /\]/ });
const LParen = createToken({ name: "LParen", pattern: /\(/ });
const RParen = createToken({ name: "RParen", pattern: /\)/ });
const Comma = createToken({ name: "Comma", pattern: /,/ });
const Colon = createToken({ name: "Colon", pattern: /:/, categories: PathChar });
const Semicolon = createToken({ name: "Semicolon", pattern: /;/ });
const Pipe = createToken({ name: "Pipe", pattern: /\|/ });
const Question = createToken({ name: "Question", pattern: /\?/ });
const Dot = createToken({ name: "Dot", pattern: /\./ });
const Slash = createToken({ name: "Slash", pattern: /\// });
const Dollar = createToken({ name: "Dollar", pattern: /\$/ });
const Equals = createToken({ name: "Equals", pattern: /=/ });
const EqEq = createToken({ name: "EqEq", pattern: /==/ });
const NotEq = createToken({ name: "NotEq", pattern: /!=/ });
const Gte = createToken({ name: "Gte", pattern: />=/ });
const Lte = createToken({ name: "Lte", pattern: /<=/ });
const Gt = createToken({ name: "Gt", pattern: />/ });
const Lt = createToken({ name: "Lt", pattern: /</ });
const AndAnd = createToken({ name: "AndAnd", pattern: /&&/ });
const OrOr = createToken({ name: "OrOr", pattern: /\|\|/ });
const Plus = createToken({ name: "Plus", pattern: /\+/ });
const Minus = createToken({ name: "Minus", pattern: /-/, categories: [PathChar, PathLitChar] });
const Star = createToken({ name: "Star", pattern: /\*/ });
const Percent = createToken({ name: "Percent", pattern: /%/ });
const Bang = createToken({ name: "Bang", pattern: /!/ });

const allTokens = [
  WhiteSpace,
  LineComment,
  PathChar,
  PathLitChar,
  Word,
  BadSymbol,
  StringLiteral,
  NumberLiteral,
  Type,
  FunctionKw,
  Match,
  Allow,
  Readonly,
  Const,
  Let,
  Return,
  If,
  Is,
  In,
  True,
  False,
  Null,
  Identifier,
  LBrace,
  RBrace,
  LBracket,
  RBracket,
  LParen,
  RParen,
  Comma,
  Colon,
  Semicolon,
  Question,
  Dot,
  Slash,
  Dollar,
  // Compound operators must precede their prefixes: `||` before `|`,
  // `==` before `=`, `<=` before `<`, `!=` before `!`.
  EqEq,
  NotEq,
  Gte,
  Lte,
  AndAnd,
  OrOr,
  Equals,
  Gt,
  Lt,
  Pipe,
  Plus,
  Minus,
  Star,
  Percent,
  Bang,
];

const lexer = new Lexer(allTokens, { positionTracking: "full" });

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

class WardParser extends EmbeddedActionsParser {
  constructor(options = {}) {
    super(allTokens, {
      recoveryEnabled: true,
      maxLookahead: 4,
      positionTracking: "full",
    });
    this.semantic = options.semantic ?? false;
    this.customDiagnostics = [];
    this.performSelfAnalysis();
  }

  file = this.RULE("file", () => {
    const declarations = [];
    this.MANY(() => {
      const decl = this.SUBRULE(this.topLevel);
      if (decl) {
        declarations.push(decl);
        return;
      }
      // Manual top-level sync: a recovered rule returns undefined and leaves
      // the cursor mid-construct. Skip to the next declaration start.
      this.SKIP_TOKEN();
      while (
        !tokenMatcher(this.LA(1), EOF) &&
        !tokenMatcher(this.LA(1), Type) &&
        !tokenMatcher(this.LA(1), FunctionKw) &&
        !tokenMatcher(this.LA(1), Match) &&
        !(tokenMatcher(this.LA(1), Word) && tokenMatcher(this.LA(2), Equals))
      ) {
        this.SKIP_TOKEN();
      }
    });
    this.CONSUME(EOF);
    return { declarations };
  });

  topLevel = this.RULE("topLevel", () => {
    return this.OR([
      { ALT: () => this.SUBRULE(this.optionVar) },
      { ALT: () => this.SUBRULE(this.typeDef) },
      { ALT: () => this.SUBRULE(this.funcDef) },
      { ALT: () => this.SUBRULE(this.pathDef) },
    ]);
  });

  optionVar = this.RULE("optionVar", () => {
    const start = this.LA(1).startOffset;
    const name = this.CONSUME(Word).image;
    this.CONSUME(Equals);
    const value = this.OR([
      { ALT: () => this.CONSUME(StringLiteral).image },
      { ALT: () => this.CONSUME(NumberLiteral).image },
    ]);
    this.OPTION(() => this.CONSUME(Semicolon));
    return { kind: "option", name, value, start, end: this.LA(0).endOffset + 1 };
  });

  typeDef = this.RULE("typeDef", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Type);
    const name = this.CONSUME(Word).image;
    this.CONSUME(Equals);
    const refs = this.SUBRULE(this.typeUnion);
    this.OPTION(() => this.CONSUME(Semicolon));
    return { kind: "type", name, refs, start, end: this.LA(0).endOffset + 1 };
  });

  funcDef = this.RULE("funcDef", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(FunctionKw);
    const name = this.CONSUME(Word).image;
    this.CONSUME(LParen);
    const params = [];
    this.OPTION(() => {
      params.push(this.CONSUME2(Word).image);
      this.MANY(() => {
        this.CONSUME(Comma);
        params.push(this.CONSUME3(Word).image);
      });
    });
    this.CONSUME(RParen);
    this.CONSUME(LBrace);
    const lets = [];
    this.MANY2(() => {
      this.CONSUME(Let);
      const letName = this.CONSUME4(Word).image;
      this.CONSUME(Equals);
      const value = this.SUBRULE(this.expr);
      this.OPTION2(() => this.CONSUME(Semicolon));
      lets.push({ name: letName, value });
    });
    this.OPTION3(() => this.CONSUME(Return));
    this.OPTION4({
      GATE: () => !tokenMatcher(this.LA(1), RBrace),
      DEF: () => this.SUBRULE2(this.expr),
    });
    this.OPTION5(() => this.CONSUME2(Semicolon));
    this.CONSUME(RBrace);
    return { kind: "function", name, params, lets, start, end: this.LA(0).endOffset + 1 };
  });

  pathDef = this.RULE("pathDef", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Match);
    this.OPTION(() => this.CONSUME(Slash));
    const parts = [this.SUBRULE(this.pathPart)];
    this.MANY(() => {
      this.CONSUME2(Slash);
      parts.push(this.SUBRULE2(this.pathPart));
    });
    const typeRefs = [];
    this.OPTION2(() => {
      this.CONSUME(Is);
      const refs = this.SUBRULE(this.typeUnion);
      if (Array.isArray(refs)) typeRefs.push(...refs);
    });
    this.CONSUME(LBrace);
    const body = [];
    this.MANY2(() => body.push(this.SUBRULE(this.pathBodyItem)));
    this.CONSUME(RBrace);
    return { kind: "match", parts, typeRefs, body, start, end: this.LA(0).endOffset + 1 };
  });

  pathBodyItem = this.RULE("pathBodyItem", () => {
    return this.OR([
      { ALT: () => this.SUBRULE(this.directive) },
      { ALT: () => this.SUBRULE(this.funcDef) },
      { ALT: () => this.SUBRULE(this.pathDef) },
    ]);
  });

  pathPart = this.RULE("pathPart", () => {
    return this.OR([
      {
        ALT: () => {
          const start = this.LA(1).startOffset;
          this.CONSUME(LBrace);
          const name = this.CONSUME(Word).image;
          const wild = this.OPTION(() => {
            this.CONSUME(Equals);
            this.OR2([
              {
                ALT: () => {
                  this.CONSUME(Star);
                  this.CONSUME2(Star);
                },
              },
              {
                // The lexer folds `**` into BadSymbol for expression baddies;
                // in a path part it is the wildcard, not an error.
                GATE: () => this.LA(1).image === "**",
                ALT: () => this.CONSUME(BadSymbol),
              },
            ]);
            return true;
          });
          this.CONSUME(RBrace);
          return { kind: wild ? "wild" : "var", name, start, end: this.LA(0).endOffset + 1 };
        },
      },
      {
        ALT: () => {
          const start = this.LA(1).startOffset;
          let value = this.CONSUME2(PathChar).image;
          this.MANY({
            GATE: () => this.isAdjacentPathToken(this.LA(1)),
            DEF: () => {
              value += this.CONSUME3(PathChar).image;
            },
          });
          return { kind: "static", value, start, end: this.LA(0).endOffset + 1 };
        },
      },
    ]);
  });

  isAdjacentPathToken(token) {
    const prev = this.LA(0);
    if (!prev || prev.endOffset + 1 !== token.startOffset) return false;
    return tokenMatcher(token, PathChar);
  }

  directive = this.RULE("directive", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Allow);
    const ops = [this.SUBRULE(this.operation)];
    this.MANY(() => {
      this.CONSUME(Comma);
      ops.push(this.SUBRULE2(this.operation));
    });
    const condition = this.OPTION(() => {
      this.CONSUME(Colon);
      this.OPTION2(() => this.CONSUME(If));
      return this.SUBRULE(this.expr);
    });
    this.OPTION3(() => this.CONSUME(Semicolon));
    if (
      this.semantic &&
      start >= 0 &&
      ops.includes("read") &&
      ops.some((o) => ["write", "create", "update", "delete"].includes(o))
    ) {
      this.customDiagnostics.push({
        code: "read-write-directive",
        message: "read and write operations cannot share one `allow` directive (upstream bug #37); split them",
        start,
        end: this.LA(0).endOffset + 1,
      });
    }
    return { kind: "directive", ops, condition, start, end: this.LA(0).endOffset + 1 };
  });

  // `read`/`get`/`list`/... are contextual keywords: valid as directive ops
  // and validation methods, but also ordinary identifiers in expressions
  // (`get(...)` is a function call). The lexer cannot reserve them globally.
  operation = this.RULE("operation", () => {
    const token = this.CONSUME(Identifier);
    if (token.startOffset >= 0 && !["read", "get", "list", "write", "create", "update", "delete"].includes(token.image)) {
      this.customDiagnostics.push({
        code: "invalid-operation",
        message: "unknown operation `" + token.image + "`",
        start: token.startOffset,
        end: token.endOffset + 1,
      });
    }
    return token.image;
  });

  // --- types ---------------------------------------------------------------

  typeUnion = this.RULE("typeUnion", () => {
    const refs = [this.SUBRULE(this.typeRef)];
    this.MANY(() => {
      this.CONSUME(Pipe);
      refs.push(this.SUBRULE2(this.typeRef));
    });
    return refs;
  });

  typeRef = this.RULE("typeRef", () => {
    const start = this.LA(1).startOffset;
    const ref = this.OR([
      { ALT: () => this.SUBRULE(this.groupedType) },
      { ALT: () => this.SUBRULE(this.atomType) },
    ]);
    const size = this.OPTION(() => {
      this.CONSUME(LBracket);
      const n = this.OPTION2(() => this.CONSUME(NumberLiteral).image);
      this.CONSUME(RBracket);
      return n;
    });
    if (size !== undefined) {
      return { kind: "list", ref, size: size === undefined ? null : Number(size), start, end: this.LA(0).endOffset + 1 };
    }
    return ref;
  });

  groupedType = this.RULE("groupedType", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(LParen);
    const refs = [this.SUBRULE(this.typeRef)];
    this.MANY(() => {
      this.CONSUME(Pipe);
      refs.push(this.SUBRULE2(this.typeRef));
    });
    this.CONSUME(RParen);
    return { kind: "grouped", refs, start, end: this.LA(0).endOffset + 1 };
  });

  atomType = this.RULE("atomType", () => {
    return this.OR([
      { ALT: () => this.SUBRULE(this.literalType) },
      {
        ALT: () => {
          const start = this.LA(1).startOffset;
          const token = this.CONSUME(Word);
          if (this.semantic && token.startOffset >= 0 && token.image === "number") {
            this.customDiagnostics.push({
              code: "number-banned",
              message: "type `number` is disallowed to avoid a common source of confusion",
              start: token.startOffset,
              end: token.endOffset + 1,
            });
          }
          return { kind: "name", name: token.image, start, end: this.LA(0).endOffset + 1 };
        },
      },
      { ALT: () => this.SUBRULE(this.inlineTypeDef) },
      { ALT: () => this.SUBRULE(this.tupleType) },
    ]);
  });

  literalType = this.RULE("literalType", () => {
    const start = this.LA(1).startOffset;
    const value = this.OR([
      { ALT: () => this.CONSUME(True).image },
      { ALT: () => this.CONSUME(False).image },
      { ALT: () => this.CONSUME(Null).image },
      { ALT: () => this.CONSUME(StringLiteral).image },
      {
        ALT: () => {
          const sign = this.OPTION(() => this.CONSUME(Minus).image) ?? "";
          return sign + this.CONSUME(NumberLiteral).image;
        },
      },
    ]);
    return { kind: "literal", value, start, end: this.LA(0).endOffset + 1 };
  });

  tupleType = this.RULE("tupleType", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(LBracket);
    const items = [this.SUBRULE(this.tupleItem)];
    this.MANY(() => {
      this.CONSUME(Comma);
      items.push(this.SUBRULE2(this.tupleItem));
    });
    this.CONSUME(RBracket);
    return { kind: "tuple", items, start, end: this.LA(0).endOffset + 1 };
  });

  tupleItem = this.RULE("tupleItem", () => {
    const refs = this.SUBRULE(this.typeUnion);
    const optional = this.OPTION(() => {
      this.CONSUME(Question);
      return true;
    });
    return { refs, optional: optional === true };
  });

  inlineTypeDef = this.RULE("inlineTypeDef", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(LBrace);
    const fields = [];
    const validations = [];
    this.MANY(() => {
      try {
        this.OR([
          { ALT: () => fields.push(this.SUBRULE(this.field)) },
          { ALT: () => validations.push(this.SUBRULE(this.validation)) },
        ]);
        this.OPTION(() => this.CONSUME(Comma));
      } catch (e) {
        // Manual sync: Chevrotain's built-in recovery resyncs to the next
        // field start (the same token that failed), makes no progress, and
        // gives up. Skip to a real boundary instead.
        while (
          !tokenMatcher(this.LA(1), Comma) &&
          !tokenMatcher(this.LA(1), RBrace) &&
          !tokenMatcher(this.LA(1), EOF)
        ) {
          this.SKIP_TOKEN();
        }
        if (tokenMatcher(this.LA(1), Comma)) this.SKIP_TOKEN();
      }
    });
    this.CONSUME(RBrace);
    return { kind: "inline", fields, validations, start, end: this.LA(0).endOffset + 1 };
  });

  field = this.RULE("field", () => {
    const start = this.LA(1).startOffset;
    this.OPTION(() => this.CONSUME(Readonly));
    const name = this.OR([
      { ALT: () => this.CONSUME(Word).image },
      { ALT: () => this.CONSUME(StringLiteral).image },
    ]);
    const optional = this.OPTION2(() => {
      this.CONSUME(Question);
      return true;
    });
    this.CONSUME(Colon);
    this.OPTION3(() => this.CONSUME(Const));
    const refs = this.SUBRULE(this.typeUnion);
    return { kind: "field", name, optional: optional === true, refs, start, end: this.LA(0).endOffset + 1 };
  }, { resyncEnabled: false });

  validation = this.RULE("validation", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Allow);
    const methods = [this.SUBRULE(this.validationMethod)];
    this.MANY(() => {
      this.CONSUME(Comma);
      methods.push(this.SUBRULE2(this.validationMethod));
    });
    this.CONSUME(Colon);
    this.OPTION(() => this.CONSUME(If));
    const body = this.SUBRULE(this.expr);
    return { kind: "validation", methods, body, start, end: this.LA(0).endOffset + 1 };
  });

  validationMethod = this.RULE("validationMethod", () => {
    const token = this.CONSUME(Identifier);
    if (token.startOffset >= 0 && !["create", "update", "delete", "write"].includes(token.image)) {
      this.customDiagnostics.push({
        code: "invalid-validation-method",
        message: "invalid validation method `" + token.image + "` (expected create, update, delete, or write)",
        start: token.startOffset,
        end: token.endOffset + 1,
      });
    }
    return token.image;
  });

  // --- expressions ---------------------------------------------------------

  expr = this.RULE("expr", () => this.SUBRULE(this.ternary));

  ternary = this.RULE("ternary", () => {
    const cond = this.SUBRULE(this.binary);
    const rest = this.OPTION(() => {
      this.CONSUME(Question);
      const thenExpr = this.SUBRULE2(this.ternary);
      this.CONSUME(Colon);
      const elseExpr = this.SUBRULE3(this.ternary);
      return { thenExpr, elseExpr };
    });
    if (rest) return { kind: "ternary", cond, ...rest };
    return cond;
  });

  binary = this.RULE("binary", () => {
    const left = this.SUBRULE(this.indexed);
    if (tokenMatcher(this.LA(1), BadSymbol)) {
      const token = this.CONSUME(BadSymbol);
      if (token.startOffset >= 0) {
        this.customDiagnostics.push({
          code: "forbidden-symbol",
          message: "symbol `" + token.image + "` not allowed",
          start: token.startOffset,
          end: token.endOffset + 1,
        });
      }
      while (
        !tokenMatcher(this.LA(1), Semicolon) &&
        !tokenMatcher(this.LA(1), RBrace) &&
        !tokenMatcher(this.LA(1), EOF)
      ) {
        this.SKIP_TOKEN();
      }
      return left;
    }
    const rest = this.OPTION({
      GATE: () => this.isBinaryOp(this.LA(1)),
      DEF: () => {
        const op = this.SUBRULE(this.binaryOp);
        const right = this.SUBRULE2(this.binary);
        return { op, right };
      },
    });
    if (rest) return { kind: "binary", left, ...rest };
    return left;
  });

  isBinaryOp(token) {
    return [
      Gte, Lte, NotEq, EqEq, OrOr, AndAnd, Plus, Minus, Star, Slash, Dot, Percent, Gt, Lt, Is, In,
    ].some((t) => tokenMatcher(token, t));
  }

  binaryOp = this.RULE("binaryOp", () => {
    return this.OR([
      { ALT: () => this.CONSUME(Gte).image },
      { ALT: () => this.CONSUME(Lte).image },
      { ALT: () => this.CONSUME(NotEq).image },
      { ALT: () => this.CONSUME(EqEq).image },
      { ALT: () => this.CONSUME(OrOr).image },
      { ALT: () => this.CONSUME(AndAnd).image },
      { ALT: () => this.CONSUME(Plus).image },
      { ALT: () => this.CONSUME(Minus).image },
      { ALT: () => this.CONSUME(Star).image },
      { ALT: () => this.CONSUME(Slash).image },
      { ALT: () => this.CONSUME(Dot).image },
      { ALT: () => this.CONSUME(Percent).image },
      { ALT: () => this.CONSUME(Gt).image },
      { ALT: () => this.CONSUME(Lt).image },
      { ALT: () => this.CONSUME(Is).image },
      { ALT: () => this.CONSUME(In).image },
    ]);
  });

  indexed = this.RULE("indexed", () => {
    const object = this.SUBRULE(this.atom);
    const rest = this.OPTION(() => {
      this.CONSUME(LBracket);
      const index = this.SUBRULE(this.expr);
      const rangeEnd = this.OPTION2(() => {
        this.CONSUME(Colon);
        return this.SUBRULE2(this.expr);
      });
      this.CONSUME(RBracket);
      return { index, rangeEnd };
    });
    if (rest) return { kind: "indexed", object, ...rest };
    return object;
  });

  atom = this.RULE("atom", () => {
    return this.OR([
      { ALT: () => this.SUBRULE(this.mapLiteral) },
      { ALT: () => this.SUBRULE(this.listLiteral) },
      { ALT: () => this.SUBRULE(this.pathLiteral) },
      { ALT: () => this.SUBRULE(this.unary) },
      { ALT: () => this.SUBRULE(this.group) },
      { ALT: () => this.SUBRULE(this.numberLiteral) },
      { ALT: () => this.SUBRULE(this.stringLiteral) },
      { ALT: () => this.SUBRULE(this.boolLiteral) },
      { ALT: () => this.SUBRULE(this.nullLiteral) },
      { ALT: () => this.SUBRULE(this.callOrVar) },
      {
        ALT: () => {
          const token = this.CONSUME(BadSymbol);
          if (token.startOffset >= 0) {
            this.customDiagnostics.push({
              code: "forbidden-symbol",
              message: "symbol `" + token.image + "` not allowed",
              start: token.startOffset,
              end: token.endOffset + 1,
            });
          }
          return { kind: "hole", start: token.startOffset, end: token.endOffset + 1 };
        },
      },
    ]);
  });

  unary = this.RULE("unary", () => {
    const start = this.LA(1).startOffset;
    const op = this.OR([
      { ALT: () => this.CONSUME(Minus).image },
      { ALT: () => this.CONSUME(Plus).image },
      { ALT: () => this.CONSUME(Bang).image },
    ]);
    const operand = this.SUBRULE(this.ternary);
    return { kind: "unary", op, operand, start, end: this.LA(0).endOffset + 1 };
  });

  group = this.RULE("group", () => {
    this.CONSUME(LParen);
    const inner = this.SUBRULE(this.expr);
    this.CONSUME(RParen);
    return inner;
  });

  numberLiteral = this.RULE("numberLiteral", () => {
    const start = this.LA(1).startOffset;
    const raw = this.CONSUME(NumberLiteral).image;
    // The token model cannot express upstream's `3 . 14` float. Detect it and
    // report the deviation instead of silently reading it as a dot expression.
    const spaced = this.OPTION({
      GATE: () => tokenMatcher(this.LA(1), Dot) && tokenMatcher(this.LA(2), NumberLiteral),
      DEF: () => {
        const dot = this.CONSUME(Dot);
        const right = this.CONSUME2(NumberLiteral);
        if (dot.startOffset >= 0) {
          this.customDiagnostics.push({
            code: "spaced-float",
            message: "float with whitespace around `.` is not supported by the token model (`" + raw + " " + dot.image + " " + right.image + "`)",
            start: dot.startOffset,
            end: right.endOffset + 1,
          });
        }
        return "." + right.image;
      },
    });
    return { kind: "number", raw: raw + (spaced ?? ""), start, end: this.LA(0).endOffset + 1 };
  });

  stringLiteral = this.RULE("stringLiteral", () => {
    const start = this.LA(1).startOffset;
    const raw = this.CONSUME(StringLiteral).image;
    return { kind: "string", raw, start, end: this.LA(0).endOffset + 1 };
  });

  boolLiteral = this.RULE("boolLiteral", () => {
    const start = this.LA(1).startOffset;
    const value = this.OR([
      { ALT: () => this.CONSUME(True).image },
      { ALT: () => this.CONSUME(False).image },
    ]);
    return { kind: "bool", value, start, end: this.LA(0).endOffset + 1 };
  });

  nullLiteral = this.RULE("nullLiteral", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Null);
    return { kind: "null", start, end: this.LA(0).endOffset + 1 };
  });

  callOrVar = this.RULE("callOrVar", () => {
    const start = this.LA(1).startOffset;
    const parts = [this.CONSUME(Word).image];
    this.MANY(() => {
      this.CONSUME(Dot);
      parts.push(this.CONSUME2(Word).image);
    });
    const args = this.OPTION(() => {
      this.CONSUME(LParen);
      const list = [];
      this.OPTION2(() => {
        list.push(this.SUBRULE(this.expr));
        this.MANY2(() => {
          this.CONSUME(Comma);
          list.push(this.SUBRULE2(this.expr));
        });
      });
      this.CONSUME(RParen);
      return list;
    });
    if (args !== undefined) {
      return { kind: "call", name: parts.join("."), args, start, end: this.LA(0).endOffset + 1 };
    }
    return { kind: "var", name: parts.join("."), start, end: this.LA(0).endOffset + 1 };
  });

  listLiteral = this.RULE("listLiteral", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(LBracket);
    const items = [];
    this.OPTION(() => {
      items.push(this.SUBRULE(this.expr));
      this.MANY(() => {
        this.CONSUME(Comma);
        items.push(this.SUBRULE2(this.expr));
      });
    });
    this.CONSUME(RBracket);
    return { kind: "list", items, start, end: this.LA(0).endOffset + 1 };
  });

  mapLiteral = this.RULE("mapLiteral", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(LBrace);
    const entries = [];
    this.OPTION(() => {
      entries.push(this.SUBRULE(this.mapEntry));
      this.MANY(() => {
        this.CONSUME(Comma);
        entries.push(this.SUBRULE2(this.mapEntry));
      });
    });
    this.CONSUME(RBrace);
    return { kind: "map", entries, start, end: this.LA(0).endOffset + 1 };
  });

  mapEntry = this.RULE("mapEntry", () => {
    const key = this.OR([
      { ALT: () => this.CONSUME(Word).image },
      { ALT: () => this.CONSUME(StringLiteral).image },
    ]);
    this.CONSUME(Colon);
    return { key, value: this.SUBRULE(this.expr) };
  });

  pathLiteral = this.RULE("pathLiteral", () => {
    const start = this.LA(1).startOffset;
    this.CONSUME(Slash);
    const parts = [this.SUBRULE(this.pathLiteralPart)];
    this.MANY(() => {
      this.CONSUME2(Slash);
      parts.push(this.SUBRULE2(this.pathLiteralPart));
    });
    return { kind: "path", parts, start, end: this.LA(0).endOffset + 1 };
  });

  pathLiteralPart = this.RULE("pathLiteralPart", () => {
    return this.OR([
      {
        ALT: () => {
          this.CONSUME(Dollar);
          this.CONSUME(LParen);
          const expr = this.SUBRULE(this.expr);
          this.CONSUME(RParen);
          return { kind: "expr", expr };
        },
      },
      {
        ALT: () => {
          let value = this.CONSUME(PathLitChar).image;
          this.MANY({
            GATE: () => this.isAdjacentPathLiteralToken(this.LA(1)),
            DEF: () => {
              value += this.CONSUME2(PathLitChar).image;
            },
          });
          return { kind: "literal", value };
        },
      },
    ]);
  });

  isAdjacentPathLiteralToken(token) {
    const prev = this.LA(0);
    if (!prev || prev.endOffset + 1 !== token.startOffset) return false;
    return tokenMatcher(token, PathLitChar);
  }
}

// ---------------------------------------------------------------------------
// Diagnostics + rendering
// ---------------------------------------------------------------------------

function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") starts.push(i + 1);
  return starts;
}

function loc(starts, pos) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: pos - starts[lo] + 1 };
}

function lineText(source, starts, line) {
  const start = starts[line - 1] ?? 0;
  const end = starts[line] ?? source.length;
  return source.slice(start, end).replace(/\r$/, "");
}

function renderDiagnostic(source, starts, d) {
  const { line, column } = loc(starts, d.start);
  const text = lineText(source, starts, line);
  const col = Math.max(1, column);
  const width = Math.max(1, Math.min(d.end - d.start, Math.max(1, text.length - col + 1)));
  const gutter = String(line).padStart(4, " ");
  return [
    `error[${d.code}]: ${d.message}`,
    `  --> ${d.filename}:${line}:${column}`,
    `   ${gutter} | ${text}`,
    `   ${" ".repeat(4)} | ${" ".repeat(col - 1)}${"^".repeat(width)}`,
  ].join("\n");
}

function parseSource(source, filename = "<input>", options = {}) {
  const lexResult = lexer.tokenize(source);
  const parser = new WardParser(options);
  parser.input = lexResult.tokens;
  let result;
  try {
    result = parser.file();
  } catch (e) {
    if (process.env.DEBUG_SPIKE) console.error("CAUGHT", e);
    result = { declarations: [] };
  }
  if (process.env.DEBUG_SPIKE) {
    console.error("TOKENS", lexResult.tokens.slice(0, 8).map((t) => t.image));
    console.error("RESULT", result);
    console.error(
      "ERRORS",
      parser.errors.map((e) => ({
        msg: e.message.split("\n")[0],
        at: e.token.image,
        offset: e.token.startOffset,
        resynced: (e.resyncedTokens ?? []).length,
        rule: e.context?.ruleStack?.join(" > "),
      })),
    );
  }
  const diagnostics = [];
  for (const e of lexResult.errors) {
    diagnostics.push({
      code: "lexer",
      message: e.message,
      start: e.offset,
      end: e.offset + 1,
    });
  }
  for (const e of parser.errors) {
    const token = e.token;
    diagnostics.push({
      code: "parser",
      message: e.message,
      start: token.startOffset ?? 0,
      end: (token.endOffset ?? 0) + 1,
      resynced: (e.resyncedTokens ?? []).length,
      rule: e.context?.ruleStack?.join(" > "),
    });
  }
  diagnostics.push(...parser.customDiagnostics);
  diagnostics.sort((a, b) => a.start - b.start);
  return { declarations: result?.declarations ?? [], diagnostics };
}

function summarize(declarations) {
  const counts = { option: 0, type: 0, function: 0, match: 0 };
  let directives = 0;
  const walk = (d) => {
    if (!d || typeof d !== "object" || typeof d.kind !== "string") return;
    counts[d.kind] = (counts[d.kind] ?? 0) + 1;
    if (d.kind === "match") {
      for (const item of d.body ?? []) {
        if (!item) continue;
        if (item.kind === "directive") directives++;
        walk(item);
      }
    }
  };
  for (const d of declarations) walk(d);
  return { ...counts, directives };
}

function runCase(label, source, filename, options = {}) {
  const started = performance.now();
  const { declarations, diagnostics } = parseSource(source, filename, options);
  const elapsed = performance.now() - started;
  const summary = summarize(declarations);
  const starts = lineStarts(source);
  console.log(`\n${"=".repeat(78)}\n${label}  (${source.length} chars, ${elapsed.toFixed(2)} ms)`);
  console.log(
    `parsed: ${summary.option} options, ${summary.type} types, ${summary.function} functions, ${summary.match} matches, ${summary.directives} directives`,
  );
  console.log(`diagnostics: ${diagnostics.length}`);
  for (const d of diagnostics) {
    console.log("\n" + renderDiagnostic(source, starts, { ...d, filename }));
  }
  return { label, elapsed, summary, diagnostics: diagnostics.length };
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

function bench(source, filename, iterations = 20) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const started = performance.now();
    parseSource(source, filename);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(
    `bench ${basename(filename)} (cold, includes parser construction): ${iterations} runs — min ${times[0].toFixed(2)} ms, median ${times[Math.floor(times.length / 2)].toFixed(2)} ms, max ${times[times.length - 1].toFixed(2)} ms`,
  );

  const parser = new WardParser();
  const tokens = lexer.tokenize(source).tokens;
  const warm = [];
  for (let i = 0; i < iterations; i++) {
    parser.input = tokens;
    parser.errors.length = 0;
    parser.customDiagnostics = [];
    const started = performance.now();
    try {
      parser.file();
    } catch {
      // ignore
    }
    warm.push(performance.now() - started);
  }
  warm.sort((a, b) => a - b);
  console.log(
    `bench ${basename(filename)} (warm, parser reused): ${iterations} runs — min ${warm[0].toFixed(2)} ms, median ${warm[Math.floor(warm.length / 2)].toFixed(2)} ms, max ${warm[warm.length - 1].toFixed(2)} ms`,
  );
}

function main() {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf("--file");
  if (fileIndex !== -1) {
    const file = args[fileIndex + 1];
    runCase(basename(file), readFileSync(file, "utf8"), file, { semantic: args.includes("--semantic") });
    return;
  }

  const complete = readFileSync(join(FIXTURES, "complete.ward"), "utf8");
  const simple = readFileSync(join(FIXTURES, "simple.ward"), "utf8");
  const quirks = readFileSync(join(FIXTURES, "quirks.ward"), "utf8");
  const broken = readFileSync(join(FIXTURES, "broken.ward"), "utf8");
  const wrapper = readFileSync(join(FIXTURES, "wrapper.ward"), "utf8");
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
