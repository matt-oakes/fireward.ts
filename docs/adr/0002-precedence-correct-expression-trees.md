# Expression trees use Firestore precedence, not upstream's flat chain

## Context

Original Fireward's `binOrExpr` parses one operator then recurses right: all 14 binary operators share one precedence and right-associate, and a unary operator's operand is a full `unit`, so `!a ? b : c` parses as `!(a ? b : c)`. The bug is invisible in output because expressions are immediately re-printed in token order.

## Decision

The rewrite builds precedence-correct, left-associative expression trees using Firestore's precedence (`||` < `&&` < equality < comparison/`is`/`in` < additive < multiplicative < unary < member/index/call), with `.` at the top. The canonical printer is order-preserving and never synthesises parentheses; source grouping nodes preserve explicit parentheses.

## Considered options

- **Mirror upstream's flat right-assoc chain:** faithful to the original parser, but encodes a wrong precedence model that any future evaluator, refactor, or semantic LSP feature inherits.
- **Precedence-correct tree with a minimal-parenthesis printer:** changes generated output, violating the policy that generated-output quirks are preserved.

## Consequences

- Generated output is unchanged because in-order traversal of either tree yields the same token sequence; a golden test pins every upstream round-trip string.
- The spec documents the precedence table.
- The ported AST equality tests need translation; the round-trip string tests pass unchanged.
