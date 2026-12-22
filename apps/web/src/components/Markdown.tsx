import { Fragment, type ReactNode } from 'react';

const INLINE_PATTERN =
  /`([^`]+)`|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\n]+)\*|_([^_\n]+)_|\[([^\]]+)\]\(([^)\s]+)\)/g;

function safeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value, 'https://example.invalid/');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return value;
    }
  } catch {
    // Invalid URLs fall back to plain text.
  }
  return null;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const regex = new RegExp(INLINE_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = regex.exec(text)) !== null) {
    if (!match[0]) {
      regex.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${index++}`;
    if (match[1] !== undefined) {
      nodes.push(<code key={key}>{match[1]}</code>);
    } else if (match[2] !== undefined) {
      nodes.push(
        <strong key={key}>
          <em>{renderInline(match[2], `${key}-em`)}</em>
        </strong>,
      );
    } else if (match[3] !== undefined) {
      nodes.push(<strong key={key}>{renderInline(match[3], `${key}-b`)}</strong>);
    } else if (match[4] !== undefined) {
      nodes.push(<strong key={key}>{renderInline(match[4], `${key}-b`)}</strong>);
    } else if (match[5] !== undefined) {
      nodes.push(<del key={key}>{renderInline(match[5], `${key}-d`)}</del>);
    } else if (match[6] !== undefined || match[7] !== undefined) {
      nodes.push(
        <em key={key}>{renderInline(match[6] ?? match[7] ?? '', `${key}-i`)}</em>,
      );
    } else if (match[8] !== undefined && match[9] !== undefined) {
      const url = safeUrl(match[9]);
      const label = renderInline(match[8], `${key}-link`);
      nodes.push(
        url ? (
          <a key={key} href={url} target="_blank" rel="noreferrer noopener">
            {label}
          </a>
        ) : (
          <Fragment key={key}>{label}</Fragment>
        ),
      );
    } else {
      nodes.push(match[0]);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function renderInlineLines(text: string, keyPrefix: string): ReactNode[] {
  return text.split('\n').map((line, index) => (
    <Fragment key={`${keyPrefix}-line-${index}`}>
      {index > 0 ? <br /> : null}
      {renderInline(line, `${keyPrefix}-${index}`)}
    </Fragment>
  ));
}

const BLOCK_START =
  /^\s*(```|#{1,6}\s|>\s?|[-*+]\s+|\d+[.)]\s+|([-*_])(?:\s*\2){2,}\s*$)/;

function renderBlocks(source: string, keyPrefix: string): ReactNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const nodes: ReactNode[] = [];
  let index = 0;
  let keyIndex = 0;
  const nextKey = (kind: string) => `${keyPrefix}-${kind}-${keyIndex++}`;

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = /^\s*```([\w-]+)?\s*$/.exec(line);
    if (fence) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index]!)) {
        codeLines.push(lines[index]!);
        index += 1;
      }
      if (index < lines.length) index += 1;
      nodes.push(
        <pre key={nextKey('code')}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const content = heading[2]!.replace(/\s+#+\s*$/, '').trim();
      const key = nextKey('h');
      if (level <= 1) {
        nodes.push(<h1 key={key}>{renderInline(content, key)}</h1>);
      } else if (level === 2) {
        nodes.push(<h2 key={key}>{renderInline(content, key)}</h2>);
      } else if (level === 3) {
        nodes.push(<h3 key={key}>{renderInline(content, key)}</h3>);
      } else {
        nodes.push(<h4 key={key}>{renderInline(content, key)}</h4>);
      }
      index += 1;
      continue;
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      nodes.push(<hr key={nextKey('hr')} />);
      index += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index]!)) {
        quoteLines.push(lines[index]!.replace(/^\s*>\s?/, ''));
        index += 1;
      }
      const key = nextKey('quote');
      nodes.push(
        <blockquote key={key}>{renderBlocks(quoteLines.join('\n'), key)}</blockquote>,
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index]!;
        if (!current.trim()) break;
        if (/^\s*[-*+]\s+/.test(current)) {
          items.push(current.replace(/^\s*[-*+]\s+/, ''));
          index += 1;
          continue;
        }
        if (BLOCK_START.test(current)) break;
        if (items.length) {
          items[items.length - 1] += `\n${current.trim()}`;
          index += 1;
          continue;
        }
        break;
      }
      const key = nextKey('ul');
      nodes.push(
        <ul key={key}>
          {items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>
              {renderInlineLines(item, `${key}-${itemIndex}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index]!;
        if (!current.trim()) break;
        if (/^\s*\d+[.)]\s+/.test(current)) {
          items.push(current.replace(/^\s*\d+[.)]\s+/, ''));
          index += 1;
          continue;
        }
        if (BLOCK_START.test(current)) break;
        if (items.length) {
          items[items.length - 1] += `\n${current.trim()}`;
          index += 1;
          continue;
        }
        break;
      }
      const key = nextKey('ol');
      nodes.push(
        <ol key={key}>
          {items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>
              {renderInlineLines(item, `${key}-${itemIndex}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length && lines[index]!.trim() && !BLOCK_START.test(lines[index]!)) {
      paragraphLines.push(lines[index]!.trim());
      index += 1;
    }
    if (!paragraphLines.length) {
      paragraphLines.push(line.trim());
      index += 1;
    }
    const key = nextKey('p');
    nodes.push(
      <p key={key}>
        {paragraphLines.map((paragraphLine, lineIndex) => (
          <Fragment key={`${key}-${lineIndex}`}>
            {lineIndex > 0 ? <br /> : null}
            {renderInline(paragraphLine, `${key}-${lineIndex}`)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return nodes;
}

export function Markdown({
  text,
  className,
}: {
  text: string | null | undefined;
  className?: string;
}) {
  const content = (text ?? '').trim();
  return (
    <div className={className ? `md-content ${className}` : 'md-content'}>
      {content ? renderBlocks(content, 'md') : null}
    </div>
  );
}
