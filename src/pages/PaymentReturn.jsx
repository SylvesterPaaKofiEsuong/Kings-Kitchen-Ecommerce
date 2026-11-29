import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { verifyPayment } from '@/lib/store-data';
import { useAuth } from '@/lib/AuthContext';

export default function PaymentReturn() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, isLoadingAuth } = useAuth();

  const reference = searchParams.get('reference') || searchParams.get('trxref');

  const [verifying, setVerifying] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const checkPayment = async () => {
    if (!reference) {
      setVerifying(false);
      setError('No payment reference was provided in the return URL.');
      return;
    }

    setVerifying(true);
    setError('');
    try {
      const res = await verifyPayment(reference);
      setResult(res);
      if (res?.order?.id) {
        navigate(`/order-confirmation/${res.order.id}`, { replace: true });
      }
    } catch (err) {
      setError(err?.message || 'Could not verify payment with Paystack.');
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    if (isLoadingAuth) return;
    if (!isAuthenticated) {
      setVerifying(false);
      return;
    }
    checkPayment();
  }, [reference, isAuthenticated, isLoadingAuth]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-border bg-card p-8 text-center shadow-sm">
        {verifying || isLoadingAuth ? (
          <>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-border bg-secondary">
              <Loader2 className="h-7 w-7 animate-spin text-[#2D4B73]" />
            </div>
            <p className="kicker mb-2">Paystack Verification</p>
            <h1 className="font-display text-2xl font-medium tracking-tight">
              Confirming your payment…
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Please wait while we verify your transaction with Paystack.
            </p>
          </>
        ) : !isAuthenticated ? (
          <>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-border bg-secondary">
              <AlertCircle className="h-7 w-7 text-amber-700" />
            </div>
            <p className="kicker mb-2">Sign In Required</p>
            <h1 className="font-display text-2xl font-medium tracking-tight">
              Please sign in to view your order
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your session is needed to verify payment reference <span className="font-mono">{reference}</span>.
            </p>
            <Link to="/login" className="btn-primary mt-6 inline-flex">
              Sign In
            </Link>
          </>
        ) : error ? (
          <>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-destructive/30 bg-destructive/10">
              <AlertCircle className="h-7 w-7 text-destructive" />
            </div>
            <p className="kicker mb-2">Verification Issue</p>
            <h1 className="font-display text-2xl font-medium tracking-tight">
              Unable to confirm payment
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
            {reference && (
              <p className="mt-3 font-mono text-xs text-muted-foreground">
                Ref: {reference}
              </p>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button type="button" onClick={checkPayment} className="btn-primary">
                <RefreshCw className="h-4 w-4" />
                Retry Verification
              </button>
              <Link to="/orders" className="btn-outline">
                View My Orders
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-border bg-[#2D4B73]/10">
              <CheckCircle2 className="h-7 w-7 text-[#2D4B73]" />
            </div>
            <p className="kicker mb-2">Payment Status</p>
            <h1 className="font-display text-2xl font-medium tracking-tight">
              {result?.verified ? 'Payment Confirmed' : `Status: ${result?.payment_status || 'Pending'}`}
            </h1>
            <div className="mt-6 flex justify-center gap-3">
              {result?.order?.id ? (
                <Link to={`/order-confirmation/${result.order.id}`} className="btn-primary">
                  View Order Confirmation
                </Link>
              ) : (
                <Link to="/orders" className="btn-primary">
                  View My Orders
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
