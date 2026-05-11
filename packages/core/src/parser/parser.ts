import { AstNodeType } from '../constants';
import type {
  ASTNode,
  BinaryExpressionNode,
  CallExpressionNode,
  LiteralNode,
  ParseResult,
} from './ast';

export type ParserBinaryOperator = BinaryExpressionNode['operator'];

export interface ParserOperatorOptions {
  additive?: readonly ParserBinaryOperator[];
  multiplicative?: readonly ParserBinaryOperator[];
  comparison?: readonly ParserBinaryOperator[];
}

export interface ParserOptions {
  keywordLiterals?: Readonly<Record<string, LiteralNode['value']>>;
  stringEscapes?: Readonly<Record<string, string>>;
  operators?: ParserOperatorOptions;
}

type BinaryOperator = ParserBinaryOperator;
type BinaryParser = () => ASTNode;

const DEFAULT_ADDITIVE_OPERATORS: readonly BinaryOperator[] = ['+', '-'];
const DEFAULT_MULTIPLICATIVE_OPERATORS: readonly BinaryOperator[] = ['*', '/'];
const DEFAULT_COMPARISON_OPERATORS: readonly BinaryOperator[] = ['==', '!=', '>=', '<=', '>', '<'];

const DEFAULT_KEYWORD_LITERALS: Readonly<Record<string, LiteralNode['value']>> = {
  true: true,
  false: false,
  null: null,
};

const DEFAULT_STRING_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
  '\\': '\\',
  '"': '"',
  "'": "'",
};

export class Parser {
  private input: string = '';
  private pos: number = 0;
  private readonly additiveOperators: ReadonlySet<BinaryOperator>;
  private readonly multiplicativeOperators: ReadonlySet<BinaryOperator>;
  private readonly comparisonOperators: readonly BinaryOperator[];
  private readonly keywordLiterals: Readonly<Record<string, LiteralNode['value']>>;
  private readonly stringEscapes: Readonly<Record<string, string>>;

  private readonly accessParsers: Readonly<Record<string, (node: ASTNode) => ASTNode>> = {
    '.': (node) => this.parseMemberAccess(node),
    '[': (node) => this.parseIndexAccess(node),
  };

  private readonly indexParsers: Readonly<Record<string, (object: ASTNode) => ASTNode>> = {
    '*': (object) => this.parseWildcardAccess(object),
    '-': () => this.error('Negative indices not supported in v0.1'),
  };

  constructor(options: ParserOptions = {}) {
    this.additiveOperators = new Set(
      resolveOperators(DEFAULT_ADDITIVE_OPERATORS, options.operators?.additive),
    );
    this.multiplicativeOperators = new Set(
      resolveOperators(DEFAULT_MULTIPLICATIVE_OPERATORS, options.operators?.multiplicative),
    );
    this.comparisonOperators = resolveOperators(
      DEFAULT_COMPARISON_OPERATORS,
      options.operators?.comparison,
    );
    this.keywordLiterals = { ...DEFAULT_KEYWORD_LITERALS, ...options.keywordLiterals };
    this.stringEscapes = { ...DEFAULT_STRING_ESCAPES, ...options.stringEscapes };
  }

  parse(input: string): ParseResult {
    this.input = input.trim();
    this.pos = 0;

    if (this.input === '') {
      return {
        ok: false,
        error: { message: 'Empty expression', position: 0 },
      };
    }

    try {
      const node = this.parseExpression();
      this.skipWhitespace();

      if (this.pos < this.input.length) {
        return {
          ok: false,
          error: {
            message: `Unexpected token at position ${this.pos}`,
            position: this.pos,
          },
        };
      }

      return { ok: true, node };
    } catch (error) {
      if (error instanceof ParseErrorException) {
        return {
          ok: false,
          error: { message: error.message, position: error.position },
        };
      }
      throw error;
    }
  }

  // Expression parsing with operator precedence
  // Lowest: ?:, then +/-, then */, then comparisons, then member/index/calls.
  private parseExpression(): ASTNode {
    return this.parseConditional();
  }

  private parseConditional(): ASTNode {
    let test = this.parseAdditive();

    this.skipWhitespace();
    if (this.match('?')) {
      const consequent = this.parseConditional();
      this.skipWhitespace();
      if (!this.match(':')) {
        this.error('Expected ":" in ternary expression');
      }
      const alternate = this.parseConditional();
      return { type: AstNodeType.ConditionalExpression, test, consequent, alternate };
    }

    return test;
  }

  private parseAdditive(): ASTNode {
    return this.parseLeftAssociativeBinary(
      () => this.parseMultiplicative(),
      this.additiveOperators,
    );
  }

  private parseMultiplicative(): ASTNode {
    return this.parseLeftAssociativeBinary(
      () => this.parseComparison(),
      this.multiplicativeOperators,
    );
  }

  private parseLeftAssociativeBinary(
    parseOperand: BinaryParser,
    operators: ReadonlySet<BinaryOperator>,
  ): ASTNode {
    let left = parseOperand();

    while (true) {
      const operator = this.matchOperator(operators);

      if (operator === undefined) {
        return left;
      }

      const right = parseOperand();
      left = this.createBinaryExpression(operator, left, right);
    }
  }

  private parseComparison(): ASTNode {
    let left = this.parsePrimary();

    const operator = this.matchOperator(this.comparisonOperators);

    if (operator !== undefined) {
      left = this.createBinaryExpression(operator, left, this.parsePrimary());
    }

    return left;
  }

  private parsePrimary(): ASTNode {
    this.skipWhitespace();

    if (this.isAlpha(this.peek())) {
      return this.parseIdentifierLike();
    }

    if (this.canStartNumber()) {
      return this.parseNumberLiteral();
    }

    if (this.isQuote(this.peek())) {
      return this.parseStringLiteral();
    }

    if (this.match('(')) {
      return this.parseParenthesizedExpression();
    }

    this.error(`Unexpected character: ${this.peek()}`);
  }

  private parseIdentifierLike(): ASTNode {
    const name = this.parseIdentifier();

    if (this.match('(')) {
      return this.parseCallExpression(name);
    }

    if (Object.hasOwn(this.keywordLiterals, name)) {
      return { type: AstNodeType.Literal, value: this.keywordLiterals[name]! };
    }

    return this.parseAccessChain({ type: AstNodeType.Identifier, name });
  }

  private parseParenthesizedExpression(): ASTNode {
    const expression = this.parseExpression();
    this.skipWhitespace();

    if (!this.match(')')) {
      this.error('Expected closing parenthesis');
    }

    return expression;
  }

  private parseCallExpression(callee: string): CallExpressionNode {
    const args: ASTNode[] = [];

    this.skipWhitespace();

    // Check for empty args
    if (this.peek() === ')') {
      this.consume(')');
      return { type: AstNodeType.CallExpression, callee, args };
    }

    // Parse arguments
    while (true) {
      this.skipWhitespace();
      args.push(this.parseExpression());

      this.skipWhitespace();
      if (this.match(')')) {
        break;
      }

      if (!this.match(',')) {
        this.error('Expected comma or closing parenthesis');
      }
    }

    return { type: AstNodeType.CallExpression, callee, args };
  }

  private parseAccessChain(node: ASTNode): ASTNode {
    let current = node;

    while (true) {
      this.skipWhitespace();
      const parseAccess = this.accessParsers[this.peek()];

      if (parseAccess === undefined) {
        return current;
      }

      current = parseAccess(current);
    }
  }

  private parseMemberAccess(object: ASTNode): ASTNode {
    this.consume('.');
    this.skipWhitespace();

    return {
      type: AstNodeType.MemberExpression,
      object,
      property: this.parseIdentifier(),
      optional: false,
    };
  }

  private parseIndexAccess(object: ASTNode): ASTNode {
    this.consume('[');
    this.skipWhitespace();

    const parseKnownIndex = this.indexParsers[this.peek()];

    if (parseKnownIndex !== undefined) {
      return parseKnownIndex(object);
    }

    if (this.isDigit(this.peek())) {
      return this.parseNumericIndexAccess(object);
    }

    if (this.isAlpha(this.peek())) {
      this.error('Dynamic indices not supported in v0.1');
    }

    this.error('Invalid index expression');
  }

  private parseWildcardAccess(object: ASTNode): ASTNode {
    this.consume('*');
    this.skipWhitespace();

    if (!this.match(']')) {
      this.error('Expected closing bracket after wildcard');
    }

    return { type: AstNodeType.WildcardExpression, object };
  }

  private parseNumericIndexAccess(object: ASTNode): ASTNode {
    const index = Number.parseInt(this.parseNumberString(), 10);

    if (!Number.isSafeInteger(index)) {
      this.error('Index exceeds safe integer range');
    }

    this.skipWhitespace();

    if (!this.match(']')) {
      this.error('Expected closing bracket');
    }

    return { type: AstNodeType.IndexExpression, object, index };
  }

  private parseIdentifier(): string {
    let result = '';

    while (this.pos < this.input.length) {
      const char = this.peek();
      if (this.isAlpha(char) || this.isDigit(char) || char === '_') {
        result += char;
        this.pos++;
      } else {
        break;
      }
    }

    if (result === '') {
      this.error('Expected identifier');
    }

    return result;
  }

  private parseNumberLiteral(): LiteralNode {
    const start = this.pos;
    let hasDot = false;

    // Handle negative sign
    if (this.peek() === '-') {
      this.pos++;
    }

    while (this.pos < this.input.length) {
      const char = this.peek();
      if (this.isDigit(char)) {
        this.pos++;
      } else if (char === '.' && !hasDot) {
        hasDot = true;
        this.pos++;
      } else {
        break;
      }
    }

    const numStr = this.input.substring(start, this.pos);
    const value = parseFloat(numStr);

    if (isNaN(value)) {
      this.error('Invalid number literal');
    }

    return { type: AstNodeType.Literal, value };
  }

  private parseNumberString(): string {
    const start = this.pos;

    while (this.pos < this.input.length && this.isDigit(this.peek())) {
      this.pos++;
    }

    return this.input.substring(start, this.pos);
  }

  private parseStringLiteral(): LiteralNode {
    const quote = this.peek();
    this.pos++; // consume opening quote

    let value = '';

    while (this.pos < this.input.length) {
      const char = this.peek();

      if (char === quote) {
        this.pos++; // consume closing quote
        return { type: AstNodeType.Literal, value };
      }

      if (char === '\\') {
        this.pos++;
        value += this.stringEscapes[this.peek()] ?? this.peek();
        this.pos++;
        continue;
      }

      value += char;
      this.pos++;
    }

    this.error('Unterminated string literal');
  }

  private peek(): string {
    if (this.pos >= this.input.length) {
      return '\0';
    }

    const char = this.input[this.pos];
    return char !== undefined ? char : '\0';
  }

  private match(expected: string): boolean {
    this.skipWhitespace();

    if (!this.input.startsWith(expected, this.pos)) {
      return false;
    }

    this.pos += expected.length;
    return true;
  }

  private matchOperator(operators: Iterable<BinaryOperator>): BinaryOperator | undefined {
    this.skipWhitespace();

    for (const operator of operators) {
      if (this.input.startsWith(operator, this.pos)) {
        this.pos += operator.length;
        return operator;
      }
    }

    return undefined;
  }

  private consume(expected: string): void {
    this.skipWhitespace();

    if (!this.input.startsWith(expected, this.pos)) {
      this.error(`Expected: ${expected}`);
    }

    this.pos += expected.length;
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length && /\s/.test(this.peek())) {
      this.pos++;
    }
  }

  private isAlpha(char: string): boolean {
    return /[a-zA-Z]/.test(char);
  }

  private isDigit(char: string): boolean {
    return /[0-9]/.test(char);
  }

  private isQuote(char: string): boolean {
    return char === '"' || char === "'";
  }

  private canStartNumber(): boolean {
    const current = this.peek();

    if (current === '-') {
      return this.isDigit(this.input[this.pos + 1] ?? '\0');
    }

    return this.isDigit(current) || current === '.';
  }

  private createBinaryExpression(
    operator: BinaryOperator,
    left: ASTNode,
    right: ASTNode,
  ): BinaryExpressionNode {
    return { type: AstNodeType.BinaryExpression, operator, left, right };
  }

  private error(message: string): never {
    throw new ParseErrorException(message, this.pos);
  }
}

class ParseErrorException extends Error {
  constructor(
    message: string,
    public position: number,
  ) {
    super(message);
    this.name = 'ParseErrorException';
  }
}

function resolveOperators(
  defaults: readonly BinaryOperator[],
  configured?: readonly BinaryOperator[],
): readonly BinaryOperator[] {
  return Array.from(new Set(configured ?? defaults)).sort(
    (left, right) => right.length - left.length,
  );
}
