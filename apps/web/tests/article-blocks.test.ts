import { describe, expect, it } from 'vitest';
import { extractArticleBlocks, pickImageSrc } from '@/modules/ingest/article-blocks';

describe('article block extraction', () => {
  it('keeps paragraph breaks when source HTML has no whitespace between blocks', () => {
    const html =
      '<div><div data-component="text-block"><p>First paragraph.</p></div>' +
      '<div data-component="text-block"><p>Second paragraph.</p></div>' +
      '<div><p>Third paragraph.</p></div></div>';
    const blocks = extractArticleBlocks(html, 'https://example.com/news/story');
    expect(blocks.paragraphs).toEqual(['First paragraph.', 'Second paragraph.', 'Third paragraph.']);
    expect(blocks.images).toEqual([]);
  });

  it('extracts article images with captions and positions, skipping placeholders and ads', () => {
    const html =
      '<div data-component="byline-block"><p><time>6 hours ago</time></p><p><span>Jane Doe</span></p></div>' +
      '<p>First paragraph.</p>' +
      '<figure>' +
      '<div><p>' +
      '<img src="https://static.example/placeholder.png" aria-label="image unavailable">' +
      '<img srcSet="https://img.example/photo-240.jpg.webp 240w, https://img.example/photo-1536.jpg.webp 1536w" src="https://img.example/photo-480.jpg.webp" alt="A real photo">' +
      '<span>Reuters</span></p></div>' +
      '<p><figcaption>A caption for the photo</figcaption></p>' +
      '</figure>' +
      '<p>Second paragraph.</p>' +
      '<figure><img src="https://ads.doubleclick.net/ad-banner.jpg" alt="Ad"></figure>' +
      '<p>Third paragraph.</p>' +
      '<img src="/images/inline.png" alt="Inline photo">';
    const blocks = extractArticleBlocks(html, 'https://example.com/news/story');

    expect(blocks.paragraphs).toEqual([
      'First paragraph.',
      'Second paragraph.',
      'Third paragraph.',
    ]);
    expect(blocks.images).toHaveLength(2);
    expect(blocks.images[0]).toEqual({
      src: 'https://img.example/photo-1536.jpg.webp',
      alt: 'A real photo',
      caption: 'Reuters · A caption for the photo',
      afterParagraph: 1,
    });
    expect(blocks.images[1]).toMatchObject({
      src: 'https://example.com/images/inline.png',
      alt: 'Inline photo',
      caption: null,
      afterParagraph: 3,
    });
  });

  it('drops duplicate title headings and byline metadata paragraphs', () => {
    const html =
      '<article><h1>Story Title</h1><p>Jane Doe</p><p>2 hours ago</p>' +
      '<p>Actual story paragraph long enough to keep.</p></article>';
    const blocks = extractArticleBlocks(html, 'https://example.com/story', {
      byline: 'Jane Doe',
      title: 'Story Title',
    });
    expect(blocks.paragraphs).toEqual(['Actual story paragraph long enough to keep.']);
  });

  it('resolves relative image URLs and skips data URI images', () => {
    const first = pickImageSrc(
      {
        getAttribute: (name: string) => (name === 'src' ? '/assets/pic.jpg' : null),
      } as unknown as Element,
      new URL('https://example.com/news/story'),
    );
    expect(first).toBe('https://example.com/assets/pic.jpg');

    const dataUri = pickImageSrc(
      {
        getAttribute: (name: string) => (name === 'src' ? 'data:image/png;base64,AAAA' : null),
      } as unknown as Element,
      new URL('https://example.com/'),
    );
    expect(dataUri).toBeNull();
  });
});
