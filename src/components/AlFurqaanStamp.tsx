import React, { useEffect, useState } from 'react';
import {
  OFFICIAL_STAMP_IMAGE_PATH,
  PAYMENT_STAMP_ASPECT_RATIO,
  PAYMENT_STAMP_IMAGE_PATH,
  PaymentStampFillData,
  getAlFurqaanDirectorSignature,
  getAlFurqaanPaymentStampDataUrl,
  getAlFurqaanStampDataUrl,
} from '../utils/stampGenerator';

const SIGNATURE_FALLBACK_SRC = '/assets/aistudio/image_c597d935.png';

interface AlFurqaanStampProps {
  className?: string;
  size?: number;
  opacity?: number;
  tilted?: boolean;
}

/**
 * Official transparent circular Al-Furqaan center seal.
 * Uses soft ink opacity and multiply blending on light paper so underlying
 * text remains completely sharp and legible.
 */
export const AlFurqaanStamp: React.FC<AlFurqaanStampProps> = ({
  className = '',
  size = 128,
  opacity = 0.84,
  tilted = false,
}) => {
  const [stampSrc, setStampSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAlFurqaanStampDataUrl({ opacity: 1, size: 512 }).then((url) => {
      if (active && url) {
        setStampSrc(url);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`inline-flex flex-col items-center justify-center pointer-events-none select-none ${
        tilted ? '-rotate-3' : ''
      } ${className}`}
      style={{ width: size, height: size, opacity }}
      aria-label="Official Stamp: Giddu-gala Hifzii Qur'aanaa Al-Furqaan - Magaalaa Ciroo - Godina Baha Oromiyaa"
    >
      <img
        src={stampSrc || OFFICIAL_STAMP_IMAGE_PATH}
        alt="Al-Furqaan Official Center Stamp"
        width={size}
        height={size}
        className="w-full h-full object-contain mix-blend-multiply"
      />
    </div>
  );
};

interface AlFurqaanSignatureProps {
  className?: string;
  width?: number;
}

export const AlFurqaanSignature: React.FC<AlFurqaanSignatureProps> = ({
  className = '',
  width = 176,
}) => {
  const [sigSrc, setSigSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAlFurqaanDirectorSignature().then((asset) => {
      if (active && asset?.dataUrl) {
        setSigSrc(asset.dataUrl);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{ width }}
      aria-label="Ustaaz Khadiir Hamzaa - Duree Markazaa"
    >
      <img
        src={sigSrc || SIGNATURE_FALLBACK_SRC}
        alt="Ustaaz Khadiir Hamzaa - Duree Markazaa"
        style={{ width }}
        className={`h-auto object-contain ${sigSrc ? '' : 'mix-blend-multiply'}`}
      />
    </div>
  );
};

interface AlFurqaanRedStampProps {
  className?: string;
  size?: number;
  opacity?: number;
  tilted?: boolean;
  label?: string;
}

/**
 * Legacy-named official verification stamp component updated to render the new
 * transparent circular Al-Furqaan center stamp across all cards, verifications,
 * and notices without obscuring underlying text.
 */
export const AlFurqaanRedStamp: React.FC<AlFurqaanRedStampProps> = ({
  className = '',
  size = 92,
  opacity = 0.80,
  tilted = false,
  label,
}) => {
  const [stampSrc, setStampSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAlFurqaanStampDataUrl({ opacity: 1, size: 512 }).then((url) => {
      if (active && url) {
        setStampSrc(url);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`inline-flex flex-col items-center justify-center pointer-events-none select-none ${
        tilted ? '-rotate-6' : ''
      } ${className}`}
      style={{ opacity }}
      aria-label={`Official Verification Stamp${label ? ` - ${label}` : ''}: Giddu-gala Hifzii Qur'aanaa Al-Furqaan - Ciroo`}
    >
      <img
        src={stampSrc || OFFICIAL_STAMP_IMAGE_PATH}
        alt="Al-Furqaan Official Stamp"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="object-contain shrink-0 mix-blend-multiply"
      />
      {label && (
        <span className="mt-0.5 px-1.5 py-0.5 rounded border border-[#1E2A78]/50 bg-white/85 dark:bg-[#0F172A]/85 text-[8px] font-black uppercase tracking-[0.12em] text-[#1E2A78] dark:text-indigo-200 leading-none whitespace-nowrap">
          {label}
        </span>
      )}
    </div>
  );
};

interface AlFurqaanPaymentStampProps extends PaymentStampFillData {
  className?: string;
  /** Adjustable rendered width in pixels; height scales automatically (1.8011 : 1). */
  width?: number;
  tilted?: boolean;
}

/**
 * Transparent rectangular "KAFFALAMEERA / PAID" payment verification stamp.
 * Automatically fills Receipt No., Ethiopian Date (DD/MM/20YY E.C.), Amount
 * (Birr), and Signature directly onto the stamp underlines without blocking text.
 */
export const AlFurqaanPaymentStamp: React.FC<AlFurqaanPaymentStampProps> = ({
  className = '',
  width = 216,
  opacity = 0.88,
  tilted = false,
  receiptNumber,
  paymentDate,
  ethiopianDay,
  ethiopianMonthNumber,
  ethiopianYear,
  amountETB,
  signatureText,
  includeDirectorSignature = true,
}) => {
  const [filledSrc, setFilledSrc] = useState<string | null>(null);
  const height = Math.round(width / PAYMENT_STAMP_ASPECT_RATIO);

  useEffect(() => {
    let active = true;
    void getAlFurqaanPaymentStampDataUrl({
      receiptNumber,
      paymentDate,
      ethiopianDay,
      ethiopianMonthNumber,
      ethiopianYear,
      amountETB,
      signatureText,
      includeDirectorSignature,
      opacity: 1,
    }).then((asset) => {
      if (active && asset?.dataUrl) {
        setFilledSrc(asset.dataUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [
    receiptNumber,
    paymentDate,
    ethiopianDay,
    ethiopianMonthNumber,
    ethiopianYear,
    amountETB,
    signatureText,
    includeDirectorSignature,
  ]);

  return (
    <div
      className={`inline-flex items-center justify-center pointer-events-none select-none ${
        tilted ? '-rotate-2' : ''
      } ${className}`}
      style={{ width, height, opacity }}
      aria-label={`Payment Verified Stamp - KAFFALAMEERA / PAID${
        receiptNumber ? ` - ${receiptNumber}` : ''
      }`}
    >
      <img
        src={filledSrc || PAYMENT_STAMP_IMAGE_PATH}
        alt="Al-Furqaan Payment Verified Stamp"
        width={width}
        height={height}
        className="w-full h-full object-contain mix-blend-multiply"
      />
    </div>
  );
};
