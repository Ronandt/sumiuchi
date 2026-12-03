import { useRef, useState } from 'react';

export function EpubDropzone({
  file,
  isEn,
  onPick,
}: Readonly<{ file: File | null; isEn: boolean; onPick: (file: File | null | undefined) => void }>) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      className={`epub-dropzone ${dragging ? 'is-dragging' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onPick(e.dataTransfer.files?.[0]);
      }}
      data-epub-dropzone="true"
    >
      <input
        ref={inputRef}
        type="file"
        accept=".epub"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-epub-input="true"
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <svg className="epub-dropzone-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
      {file ? (
        <div className="epub-dropzone-file">
          <span className="epub-filename">{file.name}</span>
          <span className="panel-subtitle">
            {isEn ? 'Click or drop another .epub to replace' : 'クリックまたはドロップで別ファイルに変更'}
          </span>
        </div>
      ) : (
        <div className="epub-dropzone-empty">
          <span>
            {isEn
              ? 'Drop a Japanese .epub file here, or click to browse'
              : '日本語の .epub ファイルをここにドロップ、またはクリックして選択'}
          </span>
          <span className="panel-subtitle">
            {isEn ? 'Processed 100% locally in your browser' : 'ブラウザ内で完結処理（外部送信なし）'}
          </span>
        </div>
      )}
    </div>
  );
}
