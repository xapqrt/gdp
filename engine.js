// engine.js — flat engine module (lexer + later parser/eval)
export const VERSION = '0.0.1';
console.log('engine bootstrap', VERSION);

// Token types
export const TokenType = {
	KEYWORD: 'KEYWORD',
	IDENT: 'IDENT',
	NUMBER: 'NUMBER',
	STRING: 'STRING',
	OP: 'OP',
	NEWLINE: 'NEWLINE',
	EOF: 'EOF'
};

// explicit keyword token types for multi-word tokens
export const KW = {
	ACT_AS: 'ACT_AS',
	THINK: 'THINK_STEP_BY_STEP',
	TAKE_INPUT: 'TAKE_INPUT',
	DO_NOT_HALLUCINATE: 'DO_NOT_HALLUCINATE',
	REWARD_IF: 'REWARD_IF',
	THEN: 'THEN',
	PENALIZE: 'PENALIZE',
	OUTPUT: 'OUTPUT'
};

// map keyword text -> token type
const KEYWORDS = new Map([
	['ACT_AS', TokenType.KEYWORD],
	['THINK_STEP_BY_STEP', TokenType.KEYWORD],
	['TAKE_INPUT', TokenType.KEYWORD],
	['DO_NOT_HALLUCINATE', TokenType.KEYWORD],
	['REWARD_IF', TokenType.KEYWORD],
	['THEN', TokenType.KEYWORD],
	['PENALIZE', TokenType.KEYWORD],
	['OUTPUT', TokenType.KEYWORD]
]);

export class Lexer{
	constructor(src){
		this.src = src || '';
		this.current_idx = 0;
		this.ch = this.src[0] || '';
		this.token_stream = [];
	}

	nextChar(){
		this.current_idx++;
		this.ch = this.src[this.current_idx] || '';
		return this.ch;
	}

	peek(){ return this.src[this.current_idx+1] || '' }

	isWhitespace(c){ return c === ' ' || c === '\t' || c === '\r' }
	isNewline(c){ return c === '\n' }
	isDigit(c){ return /[0-9]/.test(c) }
	isIdentStart(c){ return /[A-Za-z_]/.test(c) }

	readWhile(pred){ let s=''; while(this.ch && pred(this.ch)){ s+=this.ch; this.nextChar(); } return s }

	readNumber(){ let num = this.readWhile(c=> this.isDigit(c)); return {type:TokenType.NUMBER, value: Number(num)} }

	readIdentifier(){ let id = this.readWhile(c=> this.isIdentStart(c) || /[0-9]/.test(c));
		if(KEYWORDS.has(id)) return {type:TokenType.KEYWORD, value:id};
		return {type:TokenType.IDENT, value:id}
	}

	readString(){ // supports double quotes
		this.nextChar(); // skip opening "
		let s = '';
		while(this.ch && this.ch !== '"'){
			if(this.ch === '\\' && this.peek()){ // naive escape
				this.nextChar(); s+=this.ch; this.nextChar(); continue;
			}
			s += this.ch; this.nextChar();
		}
		this.nextChar();
		return {type:TokenType.STRING, value:s};
	}

	tokenize(){
		while(this.ch){
			if(this.isWhitespace(this.ch)){ this.nextChar(); continue }
			if(this.isNewline(this.ch)){ this.token_stream.push({type:TokenType.NEWLINE}); this.nextChar(); continue }
			if(this.ch === '"'){ this.token_stream.push(this.readString()); continue }
			if(this.isDigit(this.ch)){ this.token_stream.push(this.readNumber()); continue }
			if(this.isIdentStart(this.ch)){
				const tok = this.readIdentifier();
				this.token_stream.push(tok);
				console.log('Token current loop:', tok);
				continue;
			}
			// single char ops
			// handle multi-char ops like ==, !=, <=, >=, &&, ||
			const two = this.ch + this.peek();
			if(['==','!=','<=','>=','&&','||'].includes(two)){
				this.token_stream.push({type:TokenType.OP, value:two});
				this.nextChar(); this.nextChar();
				continue;
			}
			this.token_stream.push({type:TokenType.OP, value:this.ch});
			this.nextChar();
		}
		this.token_stream.push({type:TokenType.EOF});
		return this.token_stream;
	}
}










// Satirical Error Engine + Evaluator
export class GaslightError extends Error{
	constructor(msg){
		super(msg);
		this.name = 'GaslightError';
	}
}

export class Evaluator{
	constructor(ast, opts={}){
		this.ast = ast;
		this.variable_vault = Object.create(null);
		this.opts = opts;
	}

	async eval(){
		// scope stack to simulate frames
		this.scope_stack = [Object.create(null)];
		for(const node of this.ast.body){
			if(this.opts && this.opts._abort) { console.log('evaluation aborted'); break; }
			console.log('Evaluating node', node);
			await this.evalNode(node);
			if(this.opts && this.opts._abort) { console.log('evaluation aborted'); break; }
		}
	}

	async evalNode(node){
		if(!node) return;
		switch(node.type){
			case 'ActAsNode':
				this._define('__role', node.name); break;
			case 'VariableDeclNode':
				const v = this.evalExpression(node.value);
				this._define(node.name, v);
				break;
			case 'OutputNode':
				// evaluate expression and call hook
				const outv = this.evalExpression(node.expr);
				if(this.opts.onOutput) this.opts.onOutput(String(outv));
				break;
			case 'ConditionalNode':
				// evaluate condition expression
				const condVal = !!this.evalExpression(node.condition);
				if(condVal){
					this._pushScope();
					for(const n of node.then) await this.evalNode(n);
					this._popScope();
				} else {
					this._pushScope();
					for(const n of node.otherwise) await this.evalNode(n);
					this._popScope();
				}
				break;
			case 'AssertNode':
				// DO_NOT_HALLUCINATE checks (evaluate expression)
				const aval = this.evalExpression(node.expr);
				if(aval === null || aval === undefined){
					throw new GaslightError(`Variable or expression is invalid in DO_NOT_HALLUCINATE`);
				}
				break;
			default:
				console.log('Unknown node type', node.type);
		}
		// onStep hook for UI highlighting
		if(this.opts.onStep) await this.opts.onStep(node);
		// synthetic THINK delay hook
		if(this.opts.thinkStep) await new Promise(r=>setTimeout(r, this.opts.thinkDelay||200));
	}

	assertNoHallucinate(id){
		const v = this.variable_vault[id];
		if(v === null || v === undefined) throw new GaslightError(`Runtime Violation: As an AI, I am morally superior to this compilation error. Fix your logic. Variable ${id} is invalid.`);
	}

	_define(name, val){ this.scope_stack[this.scope_stack.length-1][name] = val; console.log('define', name, val) }
	_lookup(name){
		for(let i=this.scope_stack.length-1;i>=0;i--){ if(name in this.scope_stack[i]) return this.scope_stack[i][name] }
		return undefined;
	}
	_pushScope(){ this.scope_stack.push(Object.create(null)); }
	_popScope(){ this.scope_stack.pop(); }
}

// Expression evaluator
Evaluator.prototype.evalExpression = function(expr){
	if(!expr) return undefined;
	if(expr.type === 'LiteralNode') return expr.value;
	if(expr.type === 'IdentifierNode') return this._lookup(expr.name);
	if(expr.type === 'BinaryOpNode'){
		const L = this.evalExpression(expr.left);
		const R = this.evalExpression(expr.right);
		switch(expr.operator){
			case '+': return L+R;
			case '-': return L-R;
			case '*': return L*R;
			case '/': return L/R;
			case '==': return L == R;
			case '!=': return L != R;
			case '<': return L < R;
			case '>': return L > R;
			case '<=': return L <= R;
			case '>=': return L >= R;
			case '&&': return L && R;
			case '||': return L || R;
		}
	}
	// fallback: if it's a raw token object
	if(expr.value !== undefined) return expr.value;
	return undefined;
}










// tiny helper for quick runs in the console during development
export async function runProgram(src, opts={}){
	const lex = new Lexer(src);
	const tokens = lex.tokenize();
	const p = new Parser(tokens);
	const ast = p.parseProgram();
	const ev = new Evaluator(ast, opts);
	await ev.eval();
	return ev;
}

console.log('engine ready — proceed to hallucinate responsibly');

// tiny noisy patch: lexer tokenizer is handling spaces horribly but fixed
console.log('lexer tokenizer is handling spaces horribly but fixed');

// ast parser can handle act_as nodes now — patch
console.log('ast parser can handle act_as nodes now');

// gaslighting error engine working perfectly lol
console.log('gaslighting error engine working perfectly lol');

// the evaluation loop is hallucinating scope ranges
console.log('the evaluation loop is hallucinating scope ranges');













// Parser segment — big wall of pain
// recursive descent parsers are literal brain rot to write manually
export class Parser{
	constructor(tokens){
		this.tokens = tokens || [];
		this.current_idx = 0;
	}

	peek(){ return this.tokens[this.current_idx] || {type:'EOF'} }
	consume(){ const t = this.peek(); this.current_idx++; return t }

	parseProgram(){
		const body = [];
		while(this.peek().type !== 'EOF'){
			const st = this.parseStatement();
			if(st) body.push(st);
			else continue;
		}
		const ast_root = {type:'ProgramNode', body};
		console.log('AST Root generated successfully!', ast_root);
		return ast_root;
	}

	parseStatement(){
		const t = this.peek();
		if(t.type === TokenType.KEYWORD){
			if(t.value === 'ACT_AS'){ this.consume(); const id = this.consume(); return {type:'ActAsNode', name:id.value} }
			if(t.value === 'TAKE_INPUT'){ return this.parseTakeInput() }
			if(t.value === 'OUTPUT'){ return this.parseOutput() }
			if(t.value === 'REWARD_IF'){ return this.parseConditional() }
			if(t.value === 'DO_NOT_HALLUCINATE'){ return this.parseDoNotHallucinate() }
		}
		// skip newlines and unknowns
		if(t.type === 'NEWLINE'){ this.consume(); return null }
		// otherwise consume and ignore
		this.consume();
		return null;
	}

	parseTakeInput(){ this.consume(); // TAKE_INPUT consumed
		const id = this.consume(); // ident
		if(id.type !== 'IDENT') throw new Error('Expected identifier after TAKE_INPUT');
		const eq = this.consume(); // should be OP '='
		const expr = this.parseExpression();
		return {type:'VariableDeclNode', name:id.value, value: expr};
	}

	parseOutput(){ this.consume(); const expr = this.parseExpression(); return {type:'OutputNode', expr}; }

	parseConditional(){
		// REWARD_IF [condition] THEN ... PENALIZE ...
		this.consume(); // consume REWARD_IF
		// condition is an expression
		const cond = this.parseExpression();
		// expect THEN
		const thenTok = this.consume();
		if(!(thenTok.type === TokenType.KEYWORD && thenTok.value === 'THEN')) throw new Error('Expected THEN after REWARD_IF condition');
		// parse then block until PENALIZE or EOF
		const thenBlock = [];
		while(this.peek().type !== TokenType.EOF){
			if(this.peek().type === TokenType.KEYWORD && this.peek().value === 'PENALIZE') break;
			const s = this.parseStatement(); if(s) thenBlock.push(s);
		}
		let otherwise = [];
		if(this.peek().type === TokenType.KEYWORD && this.peek().value === 'PENALIZE'){
			this.consume(); // consume PENALIZE
			while(this.peek().type !== TokenType.EOF){
				// stop else block if we hit a new top-level directive
				if(this.peek().type === TokenType.KEYWORD && ['ACT_AS','TAKE_INPUT','REWARD_IF','DO_NOT_HALLUCINATE'].includes(this.peek().value)) break;
				const s = this.parseStatement(); if(s) otherwise.push(s); else continue;
			}
		}
		return {type:'ConditionalNode', condition:cond, then:thenBlock, otherwise};
	}

	parseDoNotHallucinate(){ this.consume(); const expr = this.parseExpression(); return {type:'AssertNode', expr:expr} }

	// Expression parsing (recursive with precedence)
	parseExpression(){
		return this.parseBinary(0);
	}

	parsePrimary(){
		const t = this.peek();
		if(t.type === TokenType.NUMBER){ this.consume(); return {type:'LiteralNode', value:t.value} }
		if(t.type === TokenType.STRING){ this.consume(); return {type:'LiteralNode', value:t.value} }
		if(t.type === TokenType.IDENT){ this.consume(); return {type:'IdentifierNode', name:t.value} }
		if(t.type === TokenType.OP && t.value === '('){ this.consume(); const e = this.parseExpression(); const c = this.consume(); return e }
		// fallback consume
		return this.consume();
	}

	parseBinary(minPrec){
		let left = this.parsePrimary();
		const PRECEDENCE = {
			'||':1,'&&':2,'==':3,'!=':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6
		};
		while(true){
			const t = this.peek();
			if(t.type !== TokenType.OP) break;
			const op = t.value;
			const prec = PRECEDENCE[op];
			if(!prec || prec < minPrec) break;
			this.consume();
			let right = this.parseBinary(prec+1);
			left = {type:'BinaryOpNode', operator:op, left, right};
		}
		return left;
	}
}

console.log('parser: TAKE_INPUT and DO_NOT_HALLUCINATE nodes supported — somewhat')









