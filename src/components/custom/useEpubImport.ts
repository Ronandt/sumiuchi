import { useEffect, useRef, useState } from 'react';
import type {
  EpubExtractOptions,
  EpubImportResult,
  EpubImportStage,
} from '../../utils/epubImporter';

//parses the picked epub, re-running (debounced) when the file or extraction filters change.
//order / session size don't change which sentences exist, so they're not inputs here
export function useEpubImport(isEn: boolean, { minLength, maxLength, skipAteji }: EpubExtractOptions) {
  const [file, setFile] = useState<File | null>(null);
  const [stage, setStage] = useState<EpubImportStage | null>(null);
  const [result, setResult] = useState<EpubImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setError(null);
    setResult(null);

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setStage('dict');
      import('../../utils/epubImporter')
        .then(({ importEpubFile }) =>
          importEpubFile(file, { minLength, maxLength, skipAteji }, (s) => {
            if (!cancelled) setStage(s);
          })
        )
        .then((res) => {
          if (cancelled) return;
          setStage(null);
          if (res.sentences.length === 0) {
            setError(
              isEnRef.current
                ? 'No typeable Japanese sentences matched these length filters.'
                : '指定した条件に合う日本語の文が見つかりませんでした。文字数設定を調整してみてください。'
            );
          } else {
            setResult(res);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setStage(null);
          setError(
            err instanceof Error
              ? err.message
              : isEnRef.current
                ? 'Failed to read EPUB file.'
                : 'EPUBファイルの読み込みに失敗しました。'
          );
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file, minLength, maxLength, skipAteji]);

  const pick = (picked: File | null | undefined) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.epub')) {
      setError(isEn ? 'Please select an .epub file.' : '.epub ファイルを選択してください。');
      return;
    }
    setFile(picked);
  };

  const clear = () => {
    setFile(null);
    setStage(null);
    setResult(null);
    setError(null);
  };

  const stageLabel =
    stage === 'dict'
      ? isEn
        ? 'Loading Japanese dictionary…'
        : '日本語辞書を読み込み中…'
      : stage === 'unzip'
        ? isEn
          ? 'Reading EPUB archive…'
          : 'EPUBを展開中…'
        : stage === 'extract'
          ? isEn
            ? 'Extracting sentences…'
            : '本文から文を抽出中…'
          : null;

  return { file, pick, clear, result, error, stageLabel };
}
