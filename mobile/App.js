import React from 'react';
import Studio from './src/ui/Studio';
import LibraryPanel from './src/library/LibraryPanel';
import InspirationPage from './src/library/InspirationPage';

// Native Android entry. There is no WebView, server or account handshake at launch.
export default function App() {
  return <Studio LibraryPanel={LibraryPanel} InspirationPage={InspirationPage} />;
}
