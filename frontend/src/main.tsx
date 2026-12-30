import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { removeStoredKeys } from './lib/removeStoredKeys'

indexedDB.deleteDatabase('cqs_offline')
removeStoredKeys('cqs_list_cache_')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
