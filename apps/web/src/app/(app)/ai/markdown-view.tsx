'use client';

/** A model's Markdown as React elements. Nothing it writes is ever set as HTML. */
import { Fragment, memo } from 'react';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { parseMarkdown, type Block, type Inline } from './markdown';
import styles from './assistant.module.css';

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Copying isn’t allowed in this browser.');
  }
}

function Text({ nodes }: { nodes: Inline[] }) {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={index}>{node.text}</Fragment>;
      case 'code':
        return <code key={index}>{node.text}</code>;
      case 'break':
        return <br key={index} />;
      case 'link':
        return (
          <a
            key={index}
            href={node.href}
            title={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            <Text nodes={node.children} />
          </a>
        );
      case 'strong':
        return (
          <strong key={index}>
            <Text nodes={node.children} />
          </strong>
        );
      case 'em':
        return (
          <em key={index}>
            <Text nodes={node.children} />
          </em>
        );
    }
  });
}

function CodeCard({ language, code }: { language: string; code: string }) {
  return (
    <figure className={styles.code}>
      <figcaption>
        <Icon name="code" size={14} />
        <span>{language || 'Code'}</span>
        <button type="button" onClick={() => void copy(code)}>
          <Icon name="copy" size={14} />
          Copy
        </button>
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, index) => <BlockView key={index} block={block} />);
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'paragraph':
      return (
        <p>
          <Text nodes={block.children} />
        </p>
      );
    case 'heading': {
      // Under the page's and the conversation's own headings.
      const Heading = `h${block.level + 2}` as 'h3' | 'h4' | 'h5';
      return (
        <Heading>
          <Text nodes={block.children} />
        </Heading>
      );
    }
    case 'code':
      return <CodeCard language={block.language} code={block.text} />;
    case 'list': {
      const items = block.items.map((item, index) => {
        const only = item.length === 1 ? item[0] : undefined;
        return (
          <li key={index}>
            {only?.type === 'paragraph' ? <Text nodes={only.children} /> : <Blocks blocks={item} />}
          </li>
        );
      });
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case 'quote':
      return (
        <blockquote>
          <Blocks blocks={block.children} />
        </blockquote>
      );
    case 'table':
      return (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index} scope="col">
                    <Text nodes={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>
                      <Text nodes={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'rule':
      return <hr />;
  }
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <Blocks blocks={parseMarkdown(text)} />
    </div>
  );
});
