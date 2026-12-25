/**
 * Function inventory and complexity, read from the TypeScript syntax tree alone, so functions in
 * files no test imports are still listed.
 */
import ts from 'typescript';

export interface FunctionInfo {
  /** Relative path plus lexical name; repeated names get "~2", "~3" in source order. */
  id: string;
  file: string;
  name: string;
  kind: string;
  line: number;
  endLine: number;
  complexity: number;
  /** Branch outcomes the coverage provider must report for this function. */
  outcomes: number;
  start: number;
  end: number;
  /** Where Istanbul says the function's body starts. */
  bodyStart: number;
}

export interface SourceAnalysis {
  file: string;
  functions: FunctionInfo[];
  /** Offset of a 1-based line and 0-based column. */
  offset: (line: number, column: number) => number;
  problems: string[];
}

type Counts = Pick<FunctionInfo, 'complexity' | 'outcomes'>;

const LOGICAL = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);
const LOGICAL_ASSIGNMENT = new Set([
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);
const LOOP_OR_CATCH = new Set([
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CatchClause,
]);

export function analyzeSource(file: string, text: string): SourceAnalysis {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const functions: FunctionInfo[] = [];
  const seen = new Map<string, number>();
  const topLevel: Counts = { complexity: 1, outcomes: 0 };

  const register = (node: ts.FunctionLikeDeclaration, body: ts.Node, name: string) => {
    const repeat = (seen.get(name) ?? 0) + 1;
    seen.set(name, repeat);
    const info: FunctionInfo = {
      id: `${file}#${name}${repeat > 1 ? `~${repeat}` : ''}`,
      file,
      name,
      kind: ts.SyntaxKind[node.kind],
      line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      endLine: source.getLineAndCharacterOfPosition(node.end).line + 1,
      complexity: 1,
      outcomes: 0,
      start: node.getStart(),
      end: node.end,
      bodyStart: (ts.isExpression(body) ? unwrap(body) : body).getStart(),
    };
    functions.push(info);
    return info;
  };

  const visit = (node: ts.Node, owner: Counts, scope: string) => {
    let innerOwner = owner;
    let innerScope = scope;
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      innerScope = join(scope, functionName(node));
      innerOwner = register(node, node.body, innerScope);
    } else if (ts.isClassLike(node)) {
      innerScope = join(scope, node.name?.text ?? declaredName(node) ?? '<class>');
    }
    innerOwner.complexity += decisions(node);
    innerOwner.outcomes += branchOutcomes(node);
    ts.forEachChild(node, (child) => {
      visit(child, innerOwner, innerScope);
    });
  };
  visit(source, topLevel, '');

  return {
    file,
    functions,
    offset: (line, column) => source.getPositionOfLineAndCharacter(line - 1, column),
    problems:
      topLevel.complexity > 1
        ? [`${file}: decision logic outside any function cannot be scored; move it into a function`]
        : [],
  };
}

/**
 * Complexity added by one node. Same rules as ESLint's "complexity" rule (classic variant), which
 * the self-tests check against: if, ?:, loops, catch, non-default case, && || ??, &&= ||= ??=,
 * default values, and each optional-chaining "?.".
 */
function decisions(node: ts.Node): number {
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    return LOGICAL.has(operator) || LOGICAL_ASSIGNMENT.has(operator) ? 1 : 0;
  }
  const counts =
    LOOP_OR_CATCH.has(node.kind) ||
    ts.isIfStatement(node) ||
    ts.isConditionalExpression(node) ||
    ts.isCaseClause(node) ||
    isDefaultValue(node) ||
    hasOptionalChain(node);
  return counts ? 1 : 0;
}

/**
 * Branch outcomes Istanbul records for one node. Loops, catch, "?." and logical assignment have
 * none. A mismatch with the real coverage data fails the run, so lost branches cannot raise a score.
 */
function branchOutcomes(node: ts.Node): number {
  if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) return 2;
  if (ts.isCaseBlock(node)) return node.clauses.length;
  if (isDefaultValue(node)) return 1;
  if (isLogical(node) && !isLogical(unwrappedParent(node))) return logicalOperands(node);
  return 0;
}

function isLogical(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind);
}

function logicalOperands(node: ts.Expression): number {
  const inner = unwrap(node);
  return isLogical(inner) ? logicalOperands(inner.left) + logicalOperands(inner.right) : 1;
}

function isWrapper(node: ts.Node) {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

function unwrap(node: ts.Expression): ts.Expression {
  return isWrapper(node) ? unwrap(node.expression) : node;
}

function unwrappedParent(node: ts.Node): ts.Node {
  return isWrapper(node.parent) ? unwrappedParent(node.parent) : node.parent;
}

function isDefaultValue(node: ts.Node): boolean {
  return (ts.isParameter(node) || ts.isBindingElement(node)) && node.initializer !== undefined;
}

function hasOptionalChain(node: ts.Node): boolean {
  return (
    (ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node) ||
      ts.isCallExpression(node)) &&
    node.questionDotToken !== undefined
  );
}

function join(scope: string, name: string): string {
  return scope ? `${scope}.${name}` : name;
}

function functionName(node: ts.FunctionLikeDeclaration): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  const name = node.name?.getText() ?? declaredName(node) ?? '<anonymous>';
  if (ts.isGetAccessor(node)) return `get ${name}`;
  if (ts.isSetAccessor(node)) return `set ${name}`;
  return name;
}

/** The name an anonymous function or class gets from the variable or property it is assigned to. */
function declaredName(node: ts.Node): string | undefined {
  const { parent } = node;
  return ts.isVariableDeclaration(parent) ||
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent)
    ? parent.name.getText()
    : undefined;
}
