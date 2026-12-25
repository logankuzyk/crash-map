// The map page's script. Its words are in the HTML already, for visitors without JavaScript.
import './styles/map.css'

import words from '@words'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { MapPage } from './map-page.tsx'

createRoot(document.getElementById('map')!).render(
  <StrictMode>
    <MapPage words={words.map} />
  </StrictMode>,
)
