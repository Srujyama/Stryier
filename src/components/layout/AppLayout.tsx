import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import DemoTour from '../common/DemoTour';

export default function AppLayout() {
  return (
    <div className="flex min-h-screen bg-[#0f0f17]">
      <Sidebar />
      <main className="flex-1 overflow-auto bg-gradient-to-br from-[#0f0f17] via-[#0f0f17] to-[#0d0d1a]">
        <Outlet />
      </main>
      <DemoTour />
    </div>
  );
}
