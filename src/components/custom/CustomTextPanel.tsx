import type { UiCopy } from '../../utils/i18n';
import type { useCustomTextDraft } from './useCustomTextDraft';

export function CustomTextPanel({
  draft,
  isEn,
  t,
}: Readonly<{ draft: ReturnType<typeof useCustomTextDraft>; isEn: boolean; t: UiCopy }>) {
  const { preview, needsReadings } = draft;
  return (
    <div className="custom-text-panel">
      <p className="custom-text-hint">
        {isEn
          ? 'Paste any Japanese text (readings are generated automatically), TSV (word\treading), or 漢字[かんじ] overrides.'
          : '日本語の文章をそのまま貼り付けられます（読みを自動生成）。TSV（語句\t読み）や 漢字[かんじ] 形式にも対応。'}
      </p>

      <textarea
        className="custom-textarea"
        value={draft.rawText}
        onChange={(e) => draft.setRawText(e.target.value)}
        placeholder={t.customPlaceholder}
        autoFocus
      />

      {draft.error && (
        <div className="epub-error" role="alert">
          {draft.error}
        </div>
      )}

      {preview.length > 0 && (
        <div className="editorial-preview">
          <div className="panel-subtitle">
            {t.customParsedCount(preview.length)}
            {needsReadings ? (isEn ? ' · readings auto-generated on start' : ' · 開始時に読みを自動生成') : ''}
          </div>
          <div className="editorial-list">
            {preview.slice(0, 3).map((item) => (
              <div key={item.id} className="editorial-preview-row">
                <span className="editorial-preview-text">{item.text}</span>
                {!needsReadings && <span className="editorial-preview-kana">{item.kana}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
