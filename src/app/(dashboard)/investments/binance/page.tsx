import { InvestmentsSubnav } from '@/components/investments/investments-subnav';
import { BinanceDashboard } from '@/components/investments/binance-dashboard';

export default function BinanceInvestmentsPage() {
  return (
    <div className="monolith-page px-4 sm:px-6 space-y-5">
      <InvestmentsSubnav />
      <BinanceDashboard />
    </div>
  );
}
