import { createContext, useContext } from 'react';

export const EditorContext = createContext(null);
export const useEditor = () => useContext(EditorContext);

// Returns a focus request for this block/part if one is pending.
export function useFocusFor(id, part = 'main') {
  const { focus } = useEditor();
  return focus && focus.id === id && (focus.part || 'main') === part ? focus : null;
}
