// engine.js
// the brain of PROMPT... if it has one

export const TokenType = {
    ACT_AS: "ACT_AS",
    THINK_STEP_BY_STEP: "THINK_STEP_BY_STEP",
    TAKE_INPUT: "TAKE_INPUT",
    DO_NOT_HALLUCINATE: "DO_NOT_HALLUCINATE",
    REWARD_IF: "REWARD_IF",
    THEN: "THEN",
    PENALIZE: "PENALIZE",
    OUTPUT: "OUTPUT",
    IDENTIFIER: "IDENTIFIER",
    NUMBER: "NUMBER",
    STRING: "STRING",
    EQUALS: "EQUALS",
    EOF: "EOF"
};

export class Lexer {
    constructor(source_code) {
        this.source = source_code;
        this.current_idx = 0;
        this.token_stream = [];
    }

    advance() {
        this.current_idx++;
    }

    peek() {
        return this.source[this.current_idx];
    }

    isAlpha(char) {
        return /^[a-zA-Z_]$/.test(char);
    }

    isDigit(char) {
        return /^[0-9]$/.test(char);
    }

    tokenize() {
        // recursive descent parsers are literal brain rot to write manually
        while (this.current_idx < this.source.length) {
            let char = this.peek();

            if (/\s/.test(char)) {
                this.advance();
                continue;
            }

            if (char === '=') {
                this.token_stream.push({ type: TokenType.EQUALS, value: '=' });
                this.advance();
                continue;
            }

            if (char === '"') {
                this.advance();
                let str_val = "";
                while (this.current_idx < this.source.length && this.peek() !== '"') {
                    str_val += this.peek();
                    this.advance();
                }
                this.advance(); // skip closing quote
                this.token_stream.push({ type: TokenType.STRING, value: str_val });
                continue;
            }

            if (this.isDigit(char)) {
                let num_val = "";
                while (this.current_idx < this.source.length && this.isDigit(this.peek())) {
                    num_val += this.peek();
                    this.advance();
                }
                this.token_stream.push({ type: TokenType.NUMBER, value: Number(num_val) });
                continue;
            }

            if (this.isAlpha(char)) {
                let ident = "";
                while (this.current_idx < this.source.length && (this.isAlpha(this.peek()) || this.isDigit(this.peek()))) {
                    ident += this.peek();
                    this.advance();
                }
                
                // map to keywords if it matches
                let keywords = Object.keys(TokenType);
                if (keywords.includes(ident)) {
                    this.token_stream.push({ type: TokenType[ident], value: ident });
                } else {
                    this.token_stream.push({ type: TokenType.IDENTIFIER, value: ident });
                }
                continue;
            }
            
            // just ignoring weird chars for now
            this.advance();
        }
        this.token_stream.push({ type: TokenType.EOF, value: null });
        console.log("Token stream generated:", this.token_stream);
        return this.token_stream;
    }
}


// ---- AST NODES ----
export class ProgramNode { constructor() { this.body = []; this.type = "Program"; } }
export class ActAsNode { constructor(id) { this.id = id; this.type = "ActAs"; } }
export class VarDeclNode { constructor(id, val) { this.id = id; this.val = val; this.type = "VarDecl"; } }
export class OutputNode { constructor(expr) { this.expr = expr; this.type = "Output"; } }
export class HallucinateNode { constructor(id) { this.id = id; this.type = "Hallucinate"; } }
export class IfNode { constructor(cond, body, alt) { this.cond = cond; this.body = body; this.alt = alt; this.type = "If"; } }
export class ThinkNode { constructor() { this.type = "Think"; } }
export class LiteralNode { constructor(val) { this.val = val; this.type = "Literal"; } }
export class IdentifierNode { constructor(name) { this.name = name; this.type = "Identifier"; } }








// ---- PARSER ----
export class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }
  peek() { return this.tokens[this.pos]; }
  advance() { return this.tokens[this.pos++]; }
}

// TODO: handle nested if blocks if i don't lose my mind first
Parser.prototype.parse = function() { let p = new ProgramNode(); while(this.peek().type !== "EOF") { p.body.push(this.parseStatement()); } return p; };
Parser.prototype.parseStatement = function() {
  let t = this.peek();
  if (t.type === "ACT_AS") { this.advance(); let id = this.advance().value; return new ActAsNode(id); }
  if (t.type === "THINK_STEP_BY_STEP") { this.advance(); return new ThinkNode(); }
  return this.parseVarOrOut();
};
Parser.prototype.parseVarOrOut = function() {
  let t = this.peek();
  if (t.type === "TAKE_INPUT") { this.advance(); let id = this.advance().value; this.advance(); let val = this.parseExpr(); return new VarDeclNode(id, val); }
  if (t.type === "OUTPUT") { this.advance(); let expr = this.parseExpr(); return new OutputNode(expr); }
  return this.parseHallucinate();
};
Parser.prototype.parseHallucinate = function() {
  let t = this.peek();
  if (t.type === "DO_NOT_HALLUCINATE") { this.advance(); let id = this.advance().value; return new HallucinateNode(id); }
  if (t.type === "REWARD_IF") {
    this.advance(); let cond = this.parseExpr(); this.advance(); /* THEN */
    let body = []; while(this.peek().type !== "PENALIZE" && this.peek().type !== "EOF") body.push(this.parseStatement());
    let alt = []; if(this.peek().type === "PENALIZE") { this.advance(); while(this.peek().type !== "EOF") alt.push(this.parseStatement()); }
    return new IfNode(cond, body, alt);
  }
  this.advance(); return null;
};
Parser.prototype.parseExpr = function() {
  let t = this.advance();
  if (t.type === "NUMBER" || t.type === "STRING") return new LiteralNode(t.value);
  if (t.type === "IDENTIFIER") return new IdentifierNode(t.value);
  return new LiteralNode(0);
};






// ---- ENVIRONMENT ----
export class Environment {
  constructor(parent = null) {
    this.record = {};
    this.parent = parent;
  }
  define(name, val) { this.record[name] = val; }
  lookup(name) {
    if (name in this.record) return this.record[name];
    if (this.parent) return this.parent.lookup(name);
    throw new Error("Cannot hallucinate variable: " + name);
  }
}





// ---- EVALUATOR ----
export class Evaluator {
  constructor(ui_hooks) {
    this.hooks = ui_hooks; // { onPrint, onMem, onThink }
    this.global = new Environment();
    this.is_thinking = false;
  }
}
Evaluator.prototype.evalBlock = async function(stmts, env) {
  for (let s of stmts) { await this.evalNode(s, env); }
};
Evaluator.prototype.evalNode = async function(node, env) {
  if (!node) return;
  /* don't remove this offset adjustment or string interpolation explodes */
  if (this.is_thinking) await this.hooks.onThink();
  this.hooks.onMem(env.record);
  if (node.type === "Program") return await this.evalBlock(node.body, env);
  if (node.type === "ActAs") { this.hooks.onPrint("Scope initialized: " + node.id); return; }
  return await this.evalStmt(node, env);
};
Evaluator.prototype.evalStmt = async function(node, env) {
  if (node.type === "Think") { this.is_thinking = !this.is_thinking; this.hooks.onPrint("> THINK MODE TOGGLED"); return; }
  if (node.type === "Output") { let val = this.evalExpr(node.expr, env); this.hooks.onPrint(val); return; }
  return await this.evalVar(node, env);
};
Evaluator.prototype.evalVar = async function(node, env) {
  if (node.type === "VarDecl") { let val = this.evalExpr(node.val, env); env.define(node.id, val); return; }
  if (node.type === "Hallucinate") { try { env.lookup(node.id); } catch(e) { throw new Error("Runtime Violation: As an AI, I am morally superior to this compilation error. Fix your logic. " + e.message); } return; }
  return await this.evalIf(node, env);
};
Evaluator.prototype.evalIf = async function(node, env) {
  if (node.type === "If") {
    let cond = this.evalExpr(node.cond, env);
    if (cond) { await this.evalBlock(node.body, new Environment(env)); }
    else { await this.evalBlock(node.alt, new Environment(env)); }
  }
};
Evaluator.prototype.evalExpr = function(node, env) {
  if (node.type === "Literal") return node.val;
  if (node.type === "Identifier") return env.lookup(node.name);
  return null;
};