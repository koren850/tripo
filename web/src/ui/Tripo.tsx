// Tripo, the mascot, on the pages where there is no map yet and where there is nothing to show. Decoration only: the words
// beside it say everything.
export const Tripo = ({ big }: { big?: boolean }) => (
  <img className="tripo" src="/tripo.svg" alt="" width={big ? 120 : 72} height={big ? 120 : 72} draggable={false} />
);
