import { useState, useRef, useCallback, useEffect } from 'react';

/**
 * Web Speech API 语音识别 Hook
 * 点击按钮开始录音，自动检测停顿后结束
 */

interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
  resultIndex: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

interface UseSpeechRecognitionOptions {
  /** 语言，默认 'zh-CN' */
  lang?: string;
  /** 识别到文本后的回调 */
  onResult?: (transcript: string) => void;
  /** 识别结束回调 */
  onEnd?: () => void;
  /** 错误回调 */
  onError?: (error: string) => void;
}

interface UseSpeechRecognitionReturn {
  /** 是否正在录音 */
  isListening: boolean;
  /** 是否支持语音识别 */
  isSupported: boolean;
  /** 实时识别文本（已确认 + 临时） */
  interimTranscript: string;
  /** 开始录音 */
  startListening: () => void;
  /** 停止录音（不触发回调） */
  stopListening: () => void;
  /** 确认录音：停止并将累积文本通过 onResult 回调 */
  confirmListening: () => void;
  /** 取消录音：停止但不回调 */
  cancelListening: () => void;
}

export function useSpeechRecognition(options: UseSpeechRecognitionOptions = {}): UseSpeechRecognitionReturn {
  const {
    lang = 'zh-CN',
    onResult,
    onEnd,
    onError,
  } = options;

  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const accumulatedRef = useRef('');
  /** Whether the user intends to keep listening (controls auto-restart on unexpected end) */
  const intentActiveRef = useRef(false);

  const SpeechRecognitionCtor = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition)
    : undefined;
  const isSupported = !!SpeechRecognitionCtor;

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  }, []);

  /** 确认录音：停止识别并将累积文本通过 onResult 回调 */
  const confirmListening = useCallback(() => {
    intentActiveRef.current = false;
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    const text = accumulatedRef.current.trim();
    if (text) {
      onResult?.(text);
    }
    accumulatedRef.current = '';
    setInterimTranscript('');
    setIsListening(false);
  }, [onResult]);

  /** 取消录音：停止识别但不回调 */
  const cancelListening = useCallback(() => {
    intentActiveRef.current = false;
    accumulatedRef.current = '';
    setInterimTranscript('');
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const createRecognition = useCallback(() => {
    if (!SpeechRecognitionCtor) return null;

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let accumulated = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          accumulated += result[0].transcript;
        } else {
          interim += result[0].transcript;
        }
      }
      accumulatedRef.current = accumulated;
      setInterimTranscript(accumulated + interim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === 'no-speech' || event.error === 'aborted') {
        // These are expected when auto-restarting or cancelling; ignore
        return;
      }
      onError?.(event.error);
      intentActiveRef.current = false;
      setIsListening(false);
      setInterimTranscript('');
      accumulatedRef.current = '';
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      // Auto-restart if user hasn't explicitly stopped/confirmed/cancelled
      if (intentActiveRef.current) {
        try {
          const next = createRecognition();
          if (next) {
            recognitionRef.current = next;
            next.start();
            return; // keep isListening true
          }
        } catch {
          // Fall through to cleanup
        }
      }
      setIsListening(false);
      onEnd?.();
    };

    return recognition;
  }, [SpeechRecognitionCtor, lang, onEnd, onError]);

  const startListening = useCallback(() => {
    if (!isSupported || !SpeechRecognitionCtor) {
      onError?.('Speech recognition is not supported in this browser.');
      return;
    }

    if (isListening) return;

    accumulatedRef.current = '';
    setInterimTranscript('');
    intentActiveRef.current = true;

    const recognition = createRecognition();
    if (!recognition) return;

    recognitionRef.current = recognition;
    recognition.start();
  }, [isSupported, SpeechRecognitionCtor, isListening, onError, createRecognition]);

  return {
    isListening,
    isSupported,
    interimTranscript,
    startListening,
    stopListening,
    confirmListening,
    cancelListening,
  };
}
