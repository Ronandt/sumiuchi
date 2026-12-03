import { useEffect, useMemo, useRef, useState } from 'react';
import type { SentenceItem } from '../../types';
import { parseCustomTextAsync, previewCustomText, type CustomParseStage } from '../../data/customParser';

const SAMPLE_CUSTOM_TEXT = `明日は雨が降るらしい。傘を忘れないようにしよう。
有機化学	ゆうきかがく
日本語[にほんご]の直接[ちょくせつ]ローマ字[じ]入力[にゅうりょく]を練習[れんしゅう]します。`;

//pasted text: live preview, then a full parse (with kuromoji readings) on start
export function useCustomTextDraft(
  initialText: string,
  isEn: boolean,
  closing: boolean,
  onApply: (rawText: string, parsed: SentenceItem[]) => void
) {
  const [rawText, setRawTextState] = useState(initialText);
  const [stage, setStage] = useState<CustomParseStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => previewCustomText(rawText), [rawText]);
  const needsReadings = useMemo(() => preview.some((l) => l.needsReading), [preview]);

  //bumped on close/unmount/edit so a slow dictionary load can't apply stale text
  const tokenRef = useRef(0);
  useEffect(() => {
    const tokens = tokenRef;
    return () => {
      tokens.current++;
    };
  }, []);
  useEffect(() => {
    if (closing) tokenRef.current++;
  }, [closing]);

  const setRawText = (text: string) => {
    setRawTextState(text);
    setError(null);
    if (stage) {
      tokenRef.current++;
      setStage(null);
    }
  };

  const loadFile = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setRawTextState(await file.text());
    } catch {
      setError(isEn ? 'Could not read file.' : 'ファイルを読み込めませんでした。');
    }
  };

  const start = async () => {
    if (preview.length === 0) return;
    setError(null);
    const token = ++tokenRef.current;
    try {
      const ready = await parseCustomTextAsync(rawText, (s) => {
        if (token === tokenRef.current) setStage(s);
      });
      setStage(null);
      if (token !== tokenRef.current) return;
      if (ready.length === 0) {
        setError(isEn ? 'No typeable Japanese text was found.' : '入力できる日本語の文が見つかりませんでした。');
        return;
      }
      onApply(rawText, ready);
    } catch (err) {
      setStage(null);
      if (token !== tokenRef.current) return;
      console.error(err);
      setError(
        isEn
          ? 'Could not load the reading dictionary. Check your connection and try again.'
          : '読み辞書を読み込めませんでした。接続を確認して、もう一度お試しください。'
      );
    }
  };

  const stageLabel =
    stage === 'dict'
      ? isEn
        ? 'Loading dictionary…'
        : '辞書を読み込み中…'
      : stage === 'parse'
        ? isEn
          ? 'Generating readings…'
          : '読みを生成中…'
        : null;

  return {
    rawText,
    setRawText,
    preview,
    needsReadings,
    error,
    stageLabel,
    start,
    loadFile,
    insertSample: () => setRawText(SAMPLE_CUSTOM_TEXT),
  };
}
