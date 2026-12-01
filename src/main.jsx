import React from 'react'
import ReactDOM from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import './index.css'
import SiteRouter from './SiteRouter.jsx'
import './analytics/analytics.css'
import { readLanguage, setLanguage } from './lib/i18n.js'

setLanguage(readLanguage())
import { AuthProvider } from './hooks/useAuth.jsx'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <SiteRouter />
    </AuthProvider>
  </React.StrictMode>,
)
