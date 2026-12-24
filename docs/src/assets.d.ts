/** Vite resolves an imported image to the URL of the emitted, fingerprinted file. */
declare module '*.svg' {
  const url: string;
  export default url;
}
