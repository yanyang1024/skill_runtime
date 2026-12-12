import { Navigate, Route, Routes } from 'react-router'
import { Toaster } from 'sonner'
import Layout from '@/components/Layout'
import RoleGate from '@/components/RoleGate'
import AgentStudio from '@/pages/AgentStudio'
import Assets from '@/pages/Assets'
import Distribution from '@/pages/Distribution'
import Iterations from '@/pages/Iterations'
import Memory from '@/pages/Memory'
import NightFlow from '@/pages/NightFlow'
import Overview from '@/pages/Overview'
import Usage from '@/pages/Usage'
import { AppProvider } from '@/store'

export default function App() {
  return (
    <AppProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Overview />} />
          <Route path="/iterations" element={<RoleGate capability="iteration:manage"><Iterations /></RoleGate>} />
          <Route path="/memory" element={<Memory />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/distribution" element={<RoleGate capability="distribution:manage"><Distribution /></RoleGate>} />
          <Route path="/agent-studio" element={<AgentStudio />} />
          <Route path="/usage" element={<Usage />} />
          <Route path="/night" element={<NightFlow />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Toaster position="bottom-center" richColors closeButton toastOptions={{ className: 'stellar-toast' }} />
    </AppProvider>
  )
}
