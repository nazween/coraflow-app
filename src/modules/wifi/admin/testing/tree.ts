/**
 * Everything the rendered tree says as text, as one string: the text nodes and every string prop (labels, hints, test ids). Tests use it
 * to prove that a secret is nowhere in the view, not even in an accessibility label. (The tree itself cannot be turned into JSON: it has
 * circular references and animated values.)
 */
import { screen } from '@testing-library/react-native';

type Node = ReturnType<typeof screen.toJSON>;

export function treeText(): string {
  const out: string[] = [];
  const walk = (node: Node | string | null | undefined): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      out.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const value of Object.values(node.props ?? {})) {
      if (typeof value === 'string') out.push(value);
    }
    (node.children ?? []).forEach((child) => walk(child as Node | string));
  };
  walk(screen.toJSON());
  return out.join('\n');
}
