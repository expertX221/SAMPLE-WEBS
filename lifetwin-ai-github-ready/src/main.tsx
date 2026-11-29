import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import BluetoothTestPage from './pages/BluetoothTestPage';
import './index.css';

const app = window.location.pathname === '/bluetooth-test'
  ? <BluetoothTestPage />
  : <App />;

createRoot(document.getElementById('root')!).render(app);
