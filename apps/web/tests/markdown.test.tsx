import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '@/components/Markdown';

function html(text: string): string {
  return renderToStaticMarkup(<Markdown text={text} />);
}

describe('Markdown renderer for note explanations and examples', () => {
  it('renders inline markdown safely', () => {
    const output = html('**before** 引出 *时间* 关系，使用 `before ...` 和 ~~旧写法~~。');
    expect(output).toContain('<strong>before</strong>');
    expect(output).toContain('<em>时间</em>');
    expect(output).toContain('<code>before ...</code>');
    expect(output).toContain('<del>旧写法</del>');
  });

  it('renders headings, lists, quotes, code fences and line breaks', () => {
    const output = html(
      [
        '### 用法',
        '',
        '1. 第一点',
        '   补充说明',
        '2. 第二点',
        '',
        '- 列表 A',
        '- 列表 B',
        '',
        '> 引用',
        '',
        '```js',
        'const x = 1;',
        '```',
        '',
        '第一行',
        '第二行',
      ].join('\n'),
    );
    expect(output).toContain('<h3>用法</h3>');
    expect(output).toContain('<ol>');
    expect(output).toContain('<li>第一点<br/>补充说明</li>');
    expect(output).toContain('<ul>');
    expect(output).toContain('<blockquote>');
    expect(output).toContain('<pre><code>const x = 1;</code></pre>');
    expect(output).toContain('第一行<br/>第二行');
  });

  it('only links to safe URLs and leaves raw HTML as text', () => {
    const output = html(
      '[官网](https://example.com/a) [邮箱](mailto:a@example.com) [危险](javascript:alert(1)) <script>x</script>',
    );
    expect(output).toContain('href="https://example.com/a"');
    expect(output).toContain('href="mailto:a@example.com"');
    expect(output).not.toContain('javascript:');
    expect(output).toContain('&lt;script&gt;x&lt;/script&gt;');
  });
});
