import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { markdownSanitizeSchema } from '@/lib/markdown';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n';

/**
 * Renders Markdown produced by the AI or read from an imported repository.
 * All HTML is sanitised; raw script/iframe/style content never reaches the DOM.
 */
export const MarkdownPreview = memo(function MarkdownPreview({
  markdown,
  className,
  emptyText,
}: {
  markdown: string;
  className?: string;
  emptyText?: string;
}) {
  const { t } = useTranslation();
  if (!markdown?.trim()) {
    return <p className={cn('px-1 py-6 text-center text-[12.5px] text-muted-foreground', className)}>{emptyText ?? t('common.nothingToPreview')}</p>;
  }
  return (
    <div className={cn('markdown-body', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, markdownSanitizeSchema]]}
        components={{
          a: ({ href, children, ...props }) => (
            <a href={href} target="_blank" rel="noreferrer noopener nofollow" {...props}>
              {children}
            </a>
          ),
          img: ({ src, alt, ...props }) => (
            // Repository images are loaded lazily and never followed by credentials.
            <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" {...props} />
          ),
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
});
