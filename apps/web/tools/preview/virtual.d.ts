declare module 'preview:routes' { const routes: { parts: string[]; page: (p: object) => Promise<import('react').ReactNode>; layouts: ((p: { children: import('react').ReactNode }) => Promise<import('react').ReactNode>)[] }[]; export default routes; }
declare module 'preview:migrations' { const files: Record<string, string>; export default files; }
declare module 'preview:sizes' { const sizes: Record<string, number>; export default sizes; }
declare module 'real-pglite' { export * from '@electric-sql/pglite'; }
