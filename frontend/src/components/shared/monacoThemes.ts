import type { BeforeMount } from '@monaco-editor/react';
import type { Theme } from '@/stores/ui';

/** Monaco theme per app theme so the editor surface matches the CSS palette. */
export const EDITOR_THEMES: Record<Theme, string> = {
  navy: 'readsage-navy',
  black: 'readsage-black',
  darkred: 'readsage-darkred',
  white: 'readsage-light',
};

const sharedRules = [
  { token: 'comment', foreground: '6b7a90', fontStyle: 'italic' },
  { token: 'keyword', foreground: 'c4a7ff' },
  { token: 'string', foreground: '8fd6a8' },
  { token: 'number', foreground: 'f0b072' },
];

let themesRegistered = false;

/** Registers all ReadSage Monaco themes once before the editor mounts. */
export const configureMonacoThemes: BeforeMount = (monaco) => {
  if (themesRegistered) return;
  themesRegistered = true;
  monaco.editor.defineTheme('readsage-navy', {
    base: 'vs-dark',
    inherit: true,
    rules: sharedRules,
    colors: {
      'editor.background': '#0d1117',
      'editor.lineHighlightBackground': '#161b26',
      'editorLineNumber.foreground': '#46536b',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.selectionBackground': '#4c3d8a66',
      'editorCursor.foreground': '#a78bfa',
      'editorGutter.background': '#0d1117',
      'editorWidget.background': '#111827',
      'editorWidget.border': '#263042',
    },
  });
  monaco.editor.defineTheme('readsage-black', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b6b6b', fontStyle: 'italic' },
      ...sharedRules.slice(1),
    ],
    colors: {
      'editor.background': '#08080a',
      'editor.lineHighlightBackground': '#151518',
      'editorLineNumber.foreground': '#48484c',
      'editorLineNumber.activeForeground': '#b4b4b8',
      'editor.selectionBackground': '#4c3d8a66',
      'editorCursor.foreground': '#a78bfa',
      'editorGutter.background': '#08080a',
      'editorWidget.background': '#101013',
      'editorWidget.border': '#26262b',
    },
  });
  monaco.editor.defineTheme('readsage-darkred', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8a6a70', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'ff8fa3' },
      { token: 'string', foreground: 'f5b971' },
      { token: 'number', foreground: 'ffb86b' },
    ],
    colors: {
      'editor.background': '#170d0f',
      'editor.lineHighlightBackground': '#261518',
      'editorLineNumber.foreground': '#7a5a60',
      'editorLineNumber.activeForeground': '#d8c4c8',
      'editor.selectionBackground': '#e11d4855',
      'editorCursor.foreground': '#fb7185',
      'editorGutter.background': '#170d0f',
      'editorWidget.background': '#211114',
      'editorWidget.border': '#3a2327',
    },
  });
  monaco.editor.defineTheme('readsage-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editor.lineHighlightBackground': '#f1f5f9',
      'editorLineNumber.foreground': '#94a3b8',
      'editor.selectionBackground': '#c4b5fd66',
      'editorGutter.background': '#ffffff',
    },
  });
};
