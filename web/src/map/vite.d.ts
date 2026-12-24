// A file's address in the build (Vite's ?url imports).
declare module "*?url" {
  const url: string;
  export default url;
}
