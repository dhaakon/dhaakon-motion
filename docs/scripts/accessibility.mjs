import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const levels = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** What is wrong with the page as it stands by WCAG 2.2 A and AA, one line per element. */
export async function accessibilityProblems(browser) {
  if (!(await browser.evaluate('Boolean(window.axe)'))) await browser.evaluate(`${axe};void 0`);
  const scan = `(async () => {
    const { violations, incomplete } = await axe.run(document, {
      runOnly: { type: 'tag', values: ${JSON.stringify(levels)} },
    });
    // Text in exactly the colour behind it could be hidden on purpose, so axe only asks for a
    // review. Here it has always been a label nobody could see.
    const invisible = (node) => node.any.some((check) => check.data?.messageKey === 'equalRatio');
    return [
      ...violations,
      ...incomplete.map((rule) => ({ ...rule, nodes: rule.nodes.filter(invisible) })),
    ].flatMap(({ id, nodes }) =>
      nodes.map((node) => {
        const { contrastRatio, fgColor, bgColor } = node.any[0]?.data ?? {};
        const contrast = contrastRatio ? \` (\${contrastRatio}:1, \${fgColor} on \${bgColor})\` : '';
        return \`\${id}\${contrast}: \${node.target.join(' ')}\`;
      }),
    );
  })()`;
  // Seconds on the longest pages.
  return browser.evaluate(scan, 120_000);
}
