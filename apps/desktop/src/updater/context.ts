import { createContext, useContext } from 'react';

export interface UpdateApi {
  checkNow: () => void;
  checking: boolean;
  version: string | null;
}

export const UpdateContext = createContext<UpdateApi>({
  checkNow: () => undefined,
  checking: false,
  version: null,
});

export const useUpdate = () => useContext(UpdateContext);
