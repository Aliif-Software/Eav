import { AstNodeType } from '../constants';
import { ASTNode, LiteralNode, CallExpressionNode, ParseResult } from './ast';

export class Parser {
  private input: string = '';
  private pos: number = 0;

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
  // Lowest precedence: ? : (ternary)
  // Next: +, -
  // Medium precedence: *, /
  // High precedence: comparisons, member access, calls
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
    let left = this.parseMultiplicative();

    while (true) {
      this.skipWhitespace();
      if (this.match('+')) {
        const right = this.parseMultiplicative();
        left = { type: AstNodeType.BinaryExpression, operator: '+', left, right };
      } else if (this.match('-')) {
        const right = this.parseMultiplicative();
        left = { type: AstNodeType.BinaryExpression, operator: '-', left, right };
      } else {
        break;
      }
    }

    return left;
  }

  private parseMultiplicative(): ASTNode {
    let left = this.parseComparison();

    while (true) {
      this.skipWhitespace();
      if (this.match('*')) {
        const right = this.parseComparison();
        left = { type: AstNodeType.BinaryExpression, operator: '*', left, right };
      } else if (this.match('/')) {
        const right = this.parseComparison();
        left = { type: AstNodeType.BinaryExpression, operator: '/', left, right };
      } else {
        break;
      }
    }

    return left;
  }

  private parseComparison(): ASTNode {
    let left = this.parsePrimary();

    this.skipWhitespace();

    // Check for comparison operators
    if (this.match('==')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '==', left, right };
    } else if (this.match('!=')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '!=', left, right };
    } else if (this.match('>=')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '>=', left, right };
    } else if (this.match('<=')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '<=', left, right };
    } else if (this.match('>')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '>', left, right };
    } else if (this.match('<')) {
      const right = this.parsePrimary();
      return { type: AstNodeType.BinaryExpression, operator: '<', left, right };
    }

    return left;
  }

  private parsePrimary(): ASTNode {
    this.skipWhitespace();

    // Function call or identifier
    if (this.isAlpha(this.peek())) {
      const name = this.parseIdentifier();
      this.skipWhitespace();

      // Check for function call
      if (this.match('(')) {
        return this.parseCallExpression(name);
      }

      // Check for boolean/null literals
      if (name === 'true') {
        return { type: AstNodeType.Literal, value: true };
      }
      if (name === 'false') {
        return { type: AstNodeType.Literal, value: false };
      }
      if (name === 'null') {
        return { type: AstNodeType.Literal, value: null };
      }

      // It's an identifier - check for member/index/wildcard access
      let node: ASTNode = { type: AstNodeType.Identifier, name };

      // Chain of accesses: Price, Items[0], Items[*].Amount, etc.
      node = this.parseAccessChain(node);

      return node;
    }

    // Number literal (including negative numbers)
    if (this.isDigit(this.peek()) || this.peek() === '.' || this.peek() === '-') {
      // Check if it's a negative number (minus followed by digit)
      if (
        this.peek() === '-' &&
        this.pos + 1 < this.input.length &&
        this.isDigit(this.input[this.pos + 1]!)
      ) {
        return this.parseNumberLiteral();
      }
      // Otherwise it's a digit or decimal point
      if (this.peek() !== '-') {
        return this.parseNumberLiteral();
      }
    }

    // String literal
    if (this.peek() === '"' || this.peek() === "'") {
      return this.parseStringLiteral();
    }

    // Parenthesized expression
    if (this.match('(')) {
      const expr = this.parseExpression();
      this.skipWhitespace();
      if (!this.match(')')) {
        this.error('Expected closing parenthesis');
      }
      return expr;
    }

    this.error(`Unexpected character: ${this.peek()}`);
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
    while (true) {
      this.skipWhitespace();

      // Member access: .property
      if (this.match('.')) {
        this.skipWhitespace();
        const property = this.parseIdentifier();
        node = { type: AstNodeType.MemberExpression, object: node, property, optional: false };
      }
      // Index access: [index]
      else if (this.match('[')) {
        this.skipWhitespace();

        // Check for wildcard [*]
        if (this.match('*')) {
          this.skipWhitespace();
          if (!this.match(']')) {
            this.error('Expected closing bracket after wildcard');
          }
          node = { type: AstNodeType.WildcardExpression, object: node };
        }
        // Numeric index
        else if (this.isDigit(this.peek())) {
          const indexStr = this.parseNumberString();
          const index = parseInt(indexStr, 10);

          // Validate index
          if (index < 0) {
            this.error('Negative indices not supported in v0.1');
          }
          if (!Number.isSafeInteger(index)) {
            this.error('Index exceeds safe integer range');
          }

          this.skipWhitespace();
          if (!this.match(']')) {
            this.error('Expected closing bracket');
          }

          node = { type: AstNodeType.IndexExpression, object: node, index };
        }
        // Negative index - explicitly reject
        else if (this.peek() === '-') {
          this.error('Negative indices not supported in v0.1');
        }
        // Variable index (not supported in v0.1)
        else if (this.isAlpha(this.peek())) {
          this.error('Dynamic indices not supported in v0.1');
        } else {
          this.error('Invalid index expression');
        }
      } else {
        break;
      }
    }

    return node;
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
        const next = this.peek();
        switch (next) {
          case 'n':
            value += '\n';
            break;
          case 't':
            value += '\t';
            break;
          case 'r':
            value += '\r';
            break;
          case '\\':
            value += '\\';
            break;
          case '"':
            value += '"';
            break;
          case "'":
            value += "'";
            break;
          default:
            value += next;
        }
        this.pos++;
      } else {
        value += char;
        this.pos++;
      }
    }

    this.error('Unterminated string literal');
  }

  // Utility methods
  private peek(): string {
    if (this.pos >= this.input.length) {
      return '\0';
    }
    const char = this.input[this.pos];
    return char !== undefined ? char : '\0';
  }

  private match(expected: string): boolean {
    this.skipWhitespace();
    if (this.input.substring(this.pos, this.pos + expected.length) === expected) {
      this.pos += expected.length;
      return true;
    }
    return false;
  }

  private consume(expected: string): void {
    this.skipWhitespace();
    if (this.input.substring(this.pos, this.pos + expected.length) !== expected) {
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
