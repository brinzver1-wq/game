import 'react';
declare module '*.css';
declare module 'react' { interface CSSProperties { [name: `--${string}`]: string | number | undefined } }
