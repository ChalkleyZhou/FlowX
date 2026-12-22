import { useRef } from 'react';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';

type RichTextEditorProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
};

export function richTextToPlainText(value: string) {
  return value.replace(/\r\n/g, '\n')
    .split(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/m)
    .map((part, index) => index % 2 === 1 ? part.trimEnd() : part
      .replace(/^#{1,6}[ \t]+/gm, '')
      .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/(?<!\*)\*(\S(?:[^*\n]*?\S)?)\*(?!\*)/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1'))
    .join('')
    .trim();
}

export function RichTextEditor({ value, onChange, ...props }: RichTextEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function wrapSelection(prefix: string, suffix = prefix) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end) || '文本';
    const nextValue = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(textarea, nextValue);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }

  return <div className="overflow-hidden rounded-md border border-input bg-card">
    <div className="flex items-center gap-1 border-b border-border bg-muted/30 p-1.5">
      <Button type="button" variant="ghost" size="sm" onClick={() => wrapSelection('**')} aria-label="加粗">B</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => wrapSelection('*')} aria-label="斜体"><em>I</em></Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => wrapSelection('- ', '')} aria-label="列表">列表</Button>
      <span className="ml-2 text-xs text-muted-foreground">支持基础格式</span>
    </div>
    <Textarea
      {...props}
      ref={textareaRef}
      value={value}
      onChange={onChange}
      className="min-h-[150px] rounded-none border-0 focus-visible:ring-0"
    />
  </div>;
}
