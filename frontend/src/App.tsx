import { BrowserRouter, Route, Routes } from 'react-router-dom';

function ShopDirectoryPage() {
  return (
    <main className="page">
      <h1>Find a shop</h1>
      <p>Search the QueUp directory and join a queue in one tap.</p>
    </main>
  );
}

function ShopPage() {
  return (
    <main className="page">
      <h1>Shop queues</h1>
      <p>View live queues, join a queue, or book an appointment.</p>
    </main>
  );
}

function TvBoardPage() {
  return (
    <main className="page">
      <h1>Now serving</h1>
      <p>Fullscreen waiting-room board. Placeholder until Milestone 3.</p>
    </main>
  );
}

function DashboardPage() {
  return (
    <main className="page">
      <h1>Operator dashboard</h1>
      <p>Queue controls, appointments, analytics, and settings.</p>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ShopDirectoryPage />} />
        <Route path="/s/:slug" element={<ShopPage />} />
        <Route path="/tv/:slug" element={<TvBoardPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
      </Routes>
    </BrowserRouter>
  );
}
