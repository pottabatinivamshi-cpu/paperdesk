import { useEffect, useRef } from 'react';
import { useEditor } from './EditorContext.js';
import { parsePaste, splitReferences } from '../lib/paste.js';
import { splitAtCaret, textOnly } from '../lib/html.js';
import { uid } from '../lib/paper.js';
import { api } from '../lib/api.js';

// Paste and drop for the whole editor:
//  - a screenshot or image file (Ctrl+V or dropped on the page) becomes a figure, or fills the
//    selected figure if it has no image yet;
//  - content copied from Word or Google Docs keeps its headings, lists, tables, formatting and
//    images, split into blocks at the caret;
//  - several lines pasted into a reference become several references.
// Pastes that are just a bit of text are left to the text box (it keeps bold/italic).
const TEXT_BLOCKS = ['paragraph', 'section', 'subsection', 'subsubsection'];

async function toUploadedSrc(src) {
  if (src.startsWith('data:')) {
    const blob = await (await fetch(src)).blob();
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    return api.upload(new File([blob], `pasted.${ext}`, { type: blob.type }));
  }
  if (/^https?:/i.test(src)) return api.uploadFromUrl(src);
  if (src.startsWith('/uploads/')) return src;
  throw new Error('unsupported');
}

export default function PasteDrop({ toast }) {
  const ed = useEditor();
  const edRef = useRef(ed);
  edRef.current = ed;

  useEffect(() => {
    const blockOf = (el) => {
      const id = el?.closest?.('[data-block]')?.dataset.block;
      return id ? edRef.current.paper.blocks.find((b) => b.id === id) : null;
    };

    const imagesToFigures = async (fileList, anchorId) => {
      const e = edRef.current;
      const done = toast(`Adding ${fileList.length === 1 ? 'the image' : `${fileList.length} images`}…`, 'info', 0);
      try {
        const urls = [];
        for (const f of fileList) urls.push(await api.upload(f));
        const sel = e.paper.blocks.find((b) => b.id === e.active);
        if (sel?.type === 'figure' && !sel.src && urls.length) {
          e.update(sel.id, { src: urls.shift() });
        }
        if (urls.length) {
          const figs = urls.map((src) => ({ id: uid(), type: 'figure', src, caption: '', width: 100, wide: false }));
          e.insertBlocksAfter(anchorId ?? e.active, figs);
        }
        done?.();
        toast('Image added. Click the caption to describe it.', 'success');
      } catch (err) {
        done?.();
        toast(err.message || 'Could not add the image', 'error');
      }
    };

    const onPaste = (ev) => {
      const t = ev.target;
      if (!(t instanceof Element) || !t.closest('.canvas, .page') || t.closest('input, textarea, .modal, .check-panel')) return;
      const cd = ev.clipboardData;
      if (!cd) return;
      const e = edRef.current;
      const files = [...cd.files].filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type));
      const html = cd.getData('text/html');
      const text = cd.getData('text/plain');
      const el = t.closest('.editable');

      // Several lines into a reference: one reference per line.
      if (el?.closest('.ref-list') && /\n/.test(text.trim())) {
        const lines = splitReferences(text);
        const rid = el.closest('[data-ref]')?.dataset.ref;
        if (lines.length > 1 && rid) {
          ev.preventDefault();
          ev.stopPropagation();
          const parts = splitAtCaret(el) || ['', ''];
          e.pasteReferences(rid, lines, parts[0], parts[1]);
          return;
        }
      }

      // An image on its own (a screenshot, a copied image file).
      if (files.length && !textOnly(html || '').trim()) {
        ev.preventDefault();
        ev.stopPropagation();
        imagesToFigures(files, blockOf(t)?.id);
        return;
      }

      // A document: headings, lists, tables or images, into a paragraph or heading.
      if (!html || !el) return;
      const block = blockOf(el);
      if (!block || !TEXT_BLOCKS.includes(block.type) || el.closest('figcaption, .blk-table, .blk-list')) return;
      const blocks = parsePaste(html);
      if (!blocks.length || (blocks.length === 1 && blocks[0].type === 'paragraph')) return; // inline paste
      ev.preventDefault();
      ev.stopPropagation();
      const isHeading = block.type !== 'paragraph';
      const parts = isHeading ? null : splitAtCaret(el) || [block.html || '', ''];
      const pending = blocks.filter((b) => b._pending);
      const apply = () => {
        blocks.forEach((b) => delete b._pending);
        if (isHeading) e.insertBlocksAfter(block.id, blocks);
        else e.pasteBlocks(block.id, blocks, parts[0], parts[1]);
      };
      if (!pending.length) { apply(); return; }
      // Copy pasted images into our storage first (they may live on Google's or Word's side).
      const done = toast(`Copying ${pending.length} image${pending.length === 1 ? '' : 's'} from the pasted text…`, 'info', 0);
      Promise.all(pending.map((b) => toUploadedSrc(b.src).then((u) => { b.src = u; }).catch(() => { b.src = ''; b._failed = true; })))
        .then(() => {
          done?.();
          const failed = blocks.filter((b) => b._failed).length;
          blocks.forEach((b) => delete b._failed);
          apply();
          if (failed) toast(`${failed} image${failed === 1 ? '' : 's'} could not be copied. Click the empty figure to upload ${failed === 1 ? 'it' : 'them'}.`, 'error');
        });
    };

    const onDragOver = (ev) => {
      if ([...(ev.dataTransfer?.types || [])].includes('Files') && ev.target.closest?.('.canvas')) ev.preventDefault();
    };
    const onDrop = (ev) => {
      const files = [...(ev.dataTransfer?.files || [])].filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type));
      if (!files.length || !ev.target.closest?.('.canvas') || ev.target.closest('.fig-drop')) return;
      ev.preventDefault();
      imagesToFigures(files, blockOf(ev.target)?.id);
    };

    document.addEventListener('paste', onPaste, true);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, [toast]);

  return null;
}
