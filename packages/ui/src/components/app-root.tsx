import React from 'react';
import { APP_ROOT } from '../styles/surfaces';

/** The Spicetify entry render. The root class scopes our base styles to the app. */
export const appRoot = (App: React.ComponentType) => () => (
  <div className={APP_ROOT}>
    <App />
  </div>
);
