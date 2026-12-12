import { useEffect, useMemo, useRef, useState } from 'react';
import type { EpubExtractOptions, EpubImportStage } from '../../utils/epubImporter';
import { filterEpubExtraction, type EpubExtraction } from '../../utils/epubFilter';

//reads the picked epub once; length / ateji filters then run on the cached sentences.
//order / session size don't change which sentences exist, so they're not inputs here
export function useEpubImport(isEn: boolean, { minLength, maxLength, skipAteji }: EpubExtractOptions) {
  const [file, setFile] = useState<File | null>(null);
  const [stage, setStage] = useState<EpubImportStage | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [extraction, setExtraction] = useState<EpubExtraction | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  useEffect(() => {
    if (!file) return;
    //aborting stops the import itself (and its worker), not just the state update
    const controller = new AbortController();
    const { signal } = controller;
    setLoadError(null);
    setExtraction(null);
    setStage('unzip');
    setProgress(null);

    import('../../utils/epubImporter')
      .then(({ extractEpub }) => {
        if (signal.aborted) return null;
        return extractEpub(
          file,
          (s, fraction) => {
            if (signal.aborted) return;
            setStage(s);
            setProgress(fraction ?? null);
          },
          signal
        );
      })
      .then((res) => {
        if (!res || signal.aborted) return;
        setStage(null);
        setExtraction(res);
      })
      .catch((err) => {
        if (signal.aborted) return;
        setStage(null);
        setLoadError(
          err instanceof Error
            ? err.message
            : isEnRef.current
              ? 'Failed to read EPUB file.'
              : 'EPUBファイルの読み込みに失敗しました。'
        );
      });

    return () => controller.abort();
  }, [file]);

  const result = useMemo(() => {
    if (!extraction) return null;
    const res = filterEpubExtraction(extraction, { minLength, maxLength, skipAteji });
    return res.sentences.length > 0 ? res : null;
  }, [extraction, minLength, maxLength, skipAteji]);

  const emptyError =
    extraction && !result
      ? isEn
        ? 'No typeable Japanese sentences matched these length filters.'
        : '指定した条件に合う日本語の文が見つかりませんでした。文字数設定を調整してみてください。'
      : null;

  const pick = (picked: File | null | undefined) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.epub')) {
      setPickError(isEn ? 'Please select an .epub file.' : '.epub ファイルを選択してください。');
      return;
    }
    setPickError(null);
    setFile(picked);
  };

  const clear = () => {
    setFile(null);
    setStage(null);
    setProgress(null);
    setExtraction(null);
    setLoadError(null);
    setPickError(null);
  };

  const pct = progress !== null ? ` ${Math.floor(progress * 100)}%` : '';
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
            ? `Extracting sentences…${pct}`
            : `本文から文を抽出中…${pct}`
          : null;

  return { file, pick, clear, result, error: pickError ?? loadError ?? emptyError, stageLabel };
}
