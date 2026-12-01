/**
 * Reads module sources for the route strings they hold (D-APP-50, RouteLinksTest). It parses each file with the TypeScript
 * compiler that is already a dev dependency, so a comment, a type or a piece of JSX text can never be taken for a route. It looks
 * at every string and template literal: the argument of `router.push(...)`, a `href="..."`, a `route:` property, the helper that
 * a module calls `go(...)`.
 *
 * A template literal keeps its text and shows each `${...}` as `[x]`, which `routeFileExists` reads as "some value".
 *
 * A route is often composed from a base: `${HOD_HOME}/${id}`, `${hodProfileRoute(id)}/edit`, `${PERMISSIONS_ROUTE}/templates`.
 * When a template starts with a `${...}`, the scanner resolves that leading part before it tests the result: a top-level
 * `const NAME = <literal>` or a top-level function (or arrow) whose body is a single `return <literal>`, found in the same file
 * or, through a named import (relative or `@/`), in the file it comes from, a few steps deep. A composed template whose base it
 * cannot resolve and whose next text starts with "/" is reported in `unresolved`, so that a route can never slip past the test
 * without a trace. A composed template that resolves to something else (an API path such as `${BASE}/${id}`) is not a route.
 *
 * A file inside `__tests__` is also run by Jest as a test, so this one ends with a short self-test registered only when Jest runs
 * this very file.
 */
import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { ROOT, SRC_DIR, runsAsOwnTest } from './kit';

/** What a `${...}` becomes in the text of a template literal. */
export const PLACEHOLDER = '[x]';

/** An app route: `/m/<module>...` or a tab, `/(tabs)/<name>`. */
const ROUTE = /^\/(?:m\/[a-z]|\(tabs\)\/[a-z])/;

/** How many constants and helpers the scanner follows to resolve one base. */
const MAX_DEPTH = 6;

export interface Found {
  /** Path of the file, relative to the repository root, with forward slashes. */
  file: string;
  line: number;
  text: string;
  /** True when the text starts with a base the scanner resolved (`${HOD_HOME}/...`). */
  composed?: boolean;
}

export interface Scan {
  /** Every literal that is an app route, composed ones with their base resolved. */
  routes: Found[];
  /** The path argument of every `resolveWebUrl(...)` call (a literal, or a constant of the same file). */
  webPaths: Found[];
  /** Templates that start with a base the scanner could not resolve and go on with "/" (text as written, base as `[x]`). */
  unresolved: Found[];
}

/** Gives the text of a file, or null when there is none. Tests pass their own; the default reads the disk. */
export type Reader = (file: string) => string | null;

const diskReader: Reader = (file) => (fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null);

function relative(file: string): string {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function templateText(node: ts.TemplateExpression): string {
  let out = node.head.text;
  for (const span of node.templateSpans) out += PLACEHOLDER + span.literal.text;
  return out;
}

/** The text of a string literal, a template without parts, or a template with parts; null for anything else. */
function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return templateText(node);
  return null;
}

/** The first `const NAME = <literal>` of the file with this name, or null. */
function constantOf(source: ts.SourceFile, name: string): string | null {
  let found: string | null = null;
  const visit = (node: ts.Node) => {
    if (found !== null) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      found = literalText(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function calleeName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Resolving the base of a composed template
// ---------------------------------------------------------------------------------------------------------

interface Context {
  /** Absolute path of the file, or the name the caller gave. */
  file: string;
  source: ts.SourceFile;
}

class Resolver {
  private readonly parsed = new Map<string, ts.SourceFile | null>();

  constructor(private readonly read: Reader) {}

  parse(file: string, text?: string): ts.SourceFile | null {
    const key = path.normalize(file);
    if (this.parsed.has(key)) return this.parsed.get(key) ?? null;
    const body = text ?? this.read(key);
    const kind = key.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = body === null ? null : ts.createSourceFile(key, body, ts.ScriptTarget.Latest, true, kind);
    this.parsed.set(key, source);
    return source;
  }

  /** The file an import specifier names (relative, or `@/` for src), or null for a package. */
  private importTarget(from: string, specifier: string): Context | null {
    let base: string;
    if (specifier.startsWith('@/')) base = path.join(SRC_DIR, specifier.slice(2));
    else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
    else return null;
    for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
      const source = this.parse(candidate);
      if (source !== null) return { file: path.normalize(candidate), source };
    }
    return null;
  }

  /** The expression a top-level constant holds, or a top-level helper returns, by this name; through a named import too. */
  private lookup(ctx: Context, name: string, kind: 'const' | 'function'): { expr: ts.Expression; ctx: Context } | null {
    for (const statement of ctx.source.statements) {
      if (kind === 'function' && ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body) {
        const expr = singleReturn(statement.body);
        if (expr !== null) return { expr, ctx };
      }
      if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name || !declaration.initializer) continue;
          const init = unwrap(declaration.initializer);
          if (kind === 'const') return { expr: init, ctx };
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
            const expr = ts.isBlock(init.body) ? singleReturn(init.body) : init.body;
            if (expr !== null) return { expr, ctx };
          }
        }
      }
    }
    for (const statement of ctx.source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const element = bindings.elements.find((entry) => entry.name.text === name);
      if (!element) continue;
      const target = this.importTarget(ctx.file, statement.moduleSpecifier.text);
      return target === null ? null : this.lookup(target, element.propertyName?.text ?? name, kind);
    }
    return null;
  }

  /** The text an expression stands for when it is a literal or a base the scanner can follow; null otherwise. */
  resolve(node: ts.Expression, ctx: Context, depth: number): string | null {
    if (depth > MAX_DEPTH) return null;
    const expr = unwrap(node);
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ts.isTemplateExpression(expr)) return this.template(expr, ctx, depth);
    if (ts.isIdentifier(expr)) {
      const found = this.lookup(ctx, expr.text, 'const');
      return found === null ? null : this.resolve(found.expr, found.ctx, depth + 1);
    }
    if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
      const found = this.lookup(ctx, expr.expression.text, 'function');
      return found === null ? null : this.resolve(found.expr, found.ctx, depth + 1);
    }
    return null;
  }

  /** A template with its leading `${...}` resolved (when the head is empty) and every other part as `[x]`; null if that fails. */
  template(node: ts.TemplateExpression, ctx: Context, depth: number): string | null {
    const [first, ...rest] = node.templateSpans;
    if (node.head.text !== '') return templateText(node);
    const base = this.resolve(first.expression, ctx, depth + 1);
    if (base === null) return null;
    return base + first.literal.text + rest.map((span) => PLACEHOLDER + span.literal.text).join('');
  }
}

function unwrap(node: ts.Expression): ts.Expression {
  let expr = node;
  while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) expr = expr.expression;
  return expr;
}

function singleReturn(body: ts.Block): ts.Expression | null {
  if (body.statements.length !== 1) return null;
  const only = body.statements[0];
  return ts.isReturnStatement(only) && only.expression ? only.expression : null;
}

// ---------------------------------------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------------------------------------

function scanWith(resolver: Resolver, text: string, fileName: string): Scan {
  const absolute = path.isAbsolute(fileName);
  const source = resolver.parse(absolute ? fileName : path.join(ROOT, fileName), text) as ts.SourceFile;
  const ctx: Context = { file: path.normalize(absolute ? fileName : path.join(ROOT, fileName)), source };
  const file = absolute ? relative(fileName) : fileName;
  const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const scan: Scan = { routes: [], webPaths: [], unresolved: [] };

  const visit = (node: ts.Node) => {
    if (ts.isTemplateExpression(node) && node.head.text === '') {
      const value = resolver.template(node, ctx, 0);
      if (value !== null && ROUTE.test(value)) scan.routes.push({ file, line: lineOf(node), text: value, composed: true });
      else if (value === null && node.templateSpans[0].literal.text.startsWith('/')) {
        scan.unresolved.push({ file, line: lineOf(node), text: templateText(node) });
      }
    } else {
      const value = literalText(node);
      if (value !== null && ROUTE.test(value)) scan.routes.push({ file, line: lineOf(node), text: value });
    }

    if (ts.isCallExpression(node) && calleeName(node.expression) === 'resolveWebUrl' && node.arguments.length > 0) {
      const arg = node.arguments[0];
      const direct = literalText(arg);
      const web = direct ?? (ts.isIdentifier(arg) ? constantOf(source, arg.text) : null);
      if (web !== null) scan.webPaths.push({ file, line: lineOf(node), text: web });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return scan;
}

/**
 * Reads one source text. `fileName` decides how it is parsed (`.tsx` allows JSX), what the results say, and where its relative
 * imports point; `read` gives the text of an imported file (the disk by default).
 */
export function scanText(text: string, fileName: string, read: Reader = diskReader): Scan {
  return scanWith(new Resolver(read), text, fileName);
}

/** Reads many files. A file that holds none of the markers is not even parsed. */
export function scanFiles(files: readonly string[]): Scan {
  const resolver = new Resolver(diskReader);
  const total: Scan = { routes: [], webPaths: [], unresolved: [] };
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('/m/') && !text.includes('(tabs)') && !text.includes('resolveWebUrl') && !text.includes('${')) continue;
    const scan = scanWith(resolver, text, file);
    total.routes.push(...scan.routes);
    total.webPaths.push(...scan.webPaths);
    total.unresolved.push(...scan.unresolved);
  }
  return total;
}

if (runsAsOwnTest('scan.ts')) {
  describe('the source scanner of the Wave D tests', () => {
    it('finds routes in calls, hrefs, properties and templates, and skips comments and other text', () => {
      const text = [
        "// router.push('/m/in/a/comment')",
        '/** `/m/in/a/doc` */',
        "const a = () => router.push('/m/one');",
        'const b = `/m/two/${id}/edit`;',
        'const c = <Link href="/m/three" />;',
        "const d = { route: '/(tabs)/home' };",
        "const e = 'not a route /m/four';",
        "const f = '/api/v1/hr/employees';",
        "const PATH = '/change/password';",
        'const g = getRegistry().resolveWebUrl(PATH);',
        'const h = getRegistry().resolveWebUrl(`/admin/city-ledger/staff/${staffId}`);',
      ].join('\n');
      const scan = scanText(text, 'sample.tsx');
      expect(scan.routes.map((found) => found.text)).toEqual(['/m/one', '/m/two/[x]/edit', '/m/three', '/(tabs)/home']);
      expect(scan.routes.map((found) => found.line)).toEqual([3, 4, 5, 6]);
      expect(scan.webPaths.map((found) => found.text)).toEqual(['/change/password', '/admin/city-ledger/staff/[x]']);
      expect(scan.unresolved).toEqual([]);
    });

    it('resolves a composed route through a constant or a one-line helper of the same file or an imported one', () => {
      const dir = path.join(ROOT, 'virtual', 'mod');
      const files: Record<string, string> = {
        [path.join(dir, 'routes.ts')]: [
          "export const HOME = '/m/sample/hod';",
          'export function profileRoute(id: string): string {',
          '  return `${HOME}/${encodeURIComponent(id)}`;',
          '}',
          'export const editRoute = (id: string) => `${profileRoute(id)}/edit`;',
        ].join('\n'),
        [path.join(dir, 'components', 'Frame.tsx')]: "export const BASE_ROUTE = '/m/sample/permissions' as const;",
        [path.join(SRC_DIR, 'lib', 'virtual.ts')]: "export const ALIASED = '/m/sample/aliased';",
      };
      const read: Reader = (file) => files[path.normalize(file)] ?? null;
      const text = [
        "import { HOME, profileRoute, editRoute as edit } from './routes';",
        "import { BASE_ROUTE } from './components/Frame';",
        "import { ALIASED } from '@/lib/virtual';",
        "const API = '/api/v1/sample';",
        'go(`${HOME}/${id}`);',
        'go(`${profileRoute(id)}/edit`);',
        'go(`${BASE_ROUTE}/by-filter`);',
        'go(`${BASE_ROUTE}/user/${person.id}`);',
        'go(`${ALIASED}/x`);',
        'go(`${edit(id)}/more`);',
        'api.get(`${API}/${id}`);',
        'go(`${unknown}/somewhere`);',
        'const label = `${count} people`;',
      ].join('\n');
      const scan = scanText(text, path.join(dir, 'screens', '..', 'Screen.tsx'), read);
      expect(scan.routes.map((found) => [found.text, found.line, found.composed])).toEqual([
        ['/m/sample/hod/[x]', 5, true],
        ['/m/sample/hod/[x]/edit', 6, true],
        ['/m/sample/permissions/by-filter', 7, true],
        ['/m/sample/permissions/user/[x]', 8, true],
        ['/m/sample/aliased/x', 9, true],
        ['/m/sample/hod/[x]/edit/more', 10, true],
      ]);
      expect(scan.unresolved.map((found) => [found.text, found.line])).toEqual([['[x]/somewhere', 12]]);
    });

    it('resolves the bases in the file that defines them, as the real HOD routes file does', () => {
      const text = [
        "export const HOD_HOME = '/m/sample/hod';",
        'export function hodProfileRoute(id: number | string): string {',
        '  return `${HOD_HOME}/${encodeURIComponent(String(id))}`;',
        '}',
        'export function hodEditRoute(id: number | string): string {',
        '  return `${hodProfileRoute(id)}/edit`;',
        '}',
      ].join('\n');
      const scan = scanText(text, 'routes.ts', () => null);
      expect(scan.routes.map((found) => found.text)).toEqual(['/m/sample/hod', '/m/sample/hod/[x]', '/m/sample/hod/[x]/edit']);
    });
  });
}
