import { describe, expect, it } from 'vitest';
import { buildSnapshotHtml, sanitizeSnapshotFragment } from '@/modules/ingest/snapshot';

describe('article snapshot sanitizer', () => {
  it('drops scripts, embeds, forms, styles, event handlers and javascript URLs', () => {
    const dirty = `
      <div>
        <script>alert('xss')</script>
        <style>body{display:none}</style>
        <iframe src="https://evil.example/"></iframe>
        <form action="/steal"><input name="x"><button>Go</button></form>
        <p onclick="evil()">Hello <a href="javascript:alert(1)">bad link</a> <a href="/post/1">good link</a></p>
        <img src="/img/photo.png" onerror="steal()" alt="A photo">
        <section><strong>bold</strong></section>
      </div>
    `;
    const clean = sanitizeSnapshotFragment(dirty, 'https://example.com/news/story');
    expect(clean).not.toMatch(/<script|<style|<iframe|<form|<input|<button|onclick|onerror|javascript:/i);
    expect(clean).toContain('Hello');
    expect(clean).toContain('href="https://example.com/post/1"');
    expect(clean).toContain('target="_blank"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('src="https://example.com/img/photo.png"');
    expect(clean).toContain('alt="A photo"');
    expect(clean).toContain('<strong>bold</strong>');
    expect(clean).not.toContain('<section');
  });

  it('drops unsafe image protocols and preserves table spans', () => {
    const clean = sanitizeSnapshotFragment(
      '<img src="data:image/png;base64,AAAA" alt="inline"><table><tr><td colspan="2" rowspan="3" style="color:red">cell</td></tr></table>',
      'https://example.com/',
    );
    expect(clean).not.toContain('<img');
    expect(clean).toContain('colspan="2"');
    expect(clean).toContain('rowspan="3"');
    expect(clean).not.toContain('style=');
  });

  it('builds a full self-contained snapshot document with escaped header fields', () => {
    const html = buildSnapshotHtml({
      title: 'A <Title>',
      source: 'The <Daily>',
      sourceUrl: 'https://example.com/a?x=1&y=2',
      articleHtml: '<p>Body <em>text</em></p>',
    });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>A &lt;Title&gt;</title>');
    expect(html).toContain('The &lt;Daily&gt;');
    expect(html).toContain('https://example.com/a?x=1&amp;y=2');
    expect(html).toContain('<p>Body <em>text</em></p>');
  });
});
