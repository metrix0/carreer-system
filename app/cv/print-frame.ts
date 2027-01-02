import type { DocumentInput } from '../../server/cv/builder';
import type { PrintOptions } from '../../server/cv/print';

export const printDocument = '<!doctype html><meta charset="utf-8"><title>CV</title><div id="root"></div><script src="/cv-print.js"></script>';

export type CvPrintWindow = Window & { CvPrint?: { mount(input: DocumentInput, options?: PrintOptions): Promise<boolean> } };
