import { useState } from 'react';
import type { components } from '@/lib/api/schema';
import { acceptSwap, declineSwap } from '@/lib/api/endpoints';
import { formatWait } from '@/lib/format';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import styles from './SwapOfferBanner.module.css';

type SwapOffer = components['schemas']['SwapOffer'];
type SwapAcceptResponse = components['schemas']['SwapAcceptResponse'];

export interface SwapOfferBannerProps {
  /** Incoming PENDING offers, newest first (server ordering). */
  offers: SwapOffer[];
  /** The subscriber's own token id, used to authorize accept/decline calls. */
  tokenId: string;
  /** Called after acceptSwap succeeds, with the caller's new token details. */
  onAccepted: (response: SwapAcceptResponse) => void;
  /** Called after declineSwap succeeds, with the finalized request id. */
  onDeclined: (requestId: string) => void;
}

const PRIVACY_LINE = 'No personal details are shared — only your ticket number.';

/**
 * Vermilion alert banner pinned above the ticket card while the subscriber has
 * at least one incoming PENDING swap offer. Shows only the requester's token
 * code (never a name, phone, or initials) plus the position and wait they would
 * move to. The newest offer is rendered prominently; any additional simultaneous
 * offers are stacked below.
 */
export default function SwapOfferBanner({
  offers,
  tokenId,
  onAccepted,
  onDeclined,
}: SwapOfferBannerProps) {
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (offers.length === 0) {
    return null;
  }

  const [newest, ...stacked] = offers;

  const runOfferAction = async (
    requestId: string,
    fallbackMessage: string,
    action: () => Promise<void>,
  ) => {
    if (busyRequestId) {
      return;
    }
    setBusyRequestId(requestId);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallbackMessage);
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleAccept = (offer: SwapOffer) =>
    runOfferAction(offer.requestId, 'Could not accept the swap', async () => {
      const response = await acceptSwap(tokenId, offer.requestId);
      onAccepted(response);
    });

  const handleDecline = (offer: SwapOffer) =>
    runOfferAction(offer.requestId, 'Could not decline the swap', async () => {
      await declineSwap(tokenId, offer.requestId);
      onDeclined(offer.requestId);
    });

  return (
    <section className={styles.banner} aria-label="Incoming swap offers">
      <div className={styles.hero}>
        <div className={styles.lead}>
          <span className={styles.eyebrow}>
            <Icon name="swap_vert" size="1rem" />
            Swap Offer
          </span>
          <h2 className={styles.title}>
            Ticket <strong className={styles.code}>{newest.requesterTokenCode}</strong> wants to
            swap with you
          </h2>
          <p className={styles.meta}>
            Moves you to Position {newest.position} · {formatWait(newest.estimatedWaitSec)}
          </p>
        </div>
        <div className={styles.actions}>
          <Button
            variant="primary"
            className={styles.actionButton}
            loading={busyRequestId === newest.requestId}
            onClick={() => handleAccept(newest)}
          >
            Swap
          </Button>
          <Button
            variant="secondary"
            className={styles.actionButton}
            loading={busyRequestId === newest.requestId}
            onClick={() => handleDecline(newest)}
          >
            Decline
          </Button>
        </div>
      </div>

      {stacked.length > 0 ? (
        <ul className={styles.stack}>
          {stacked.map((offer) => (
            <li key={offer.requestId} className={styles.stackRow}>
              <span className={styles.stackCopy}>
                Ticket <strong className={styles.code}>{offer.requesterTokenCode}</strong> —
                Position {offer.position} · {formatWait(offer.estimatedWaitSec)}
              </span>
              <span className={styles.stackActions}>
                <Button
                  variant="primary"
                  className={styles.stackButton}
                  loading={busyRequestId === offer.requestId}
                  onClick={() => handleAccept(offer)}
                >
                  Swap
                </Button>
                <Button
                  variant="secondary"
                  className={styles.stackButton}
                  loading={busyRequestId === offer.requestId}
                  onClick={() => handleDecline(offer)}
                >
                  Decline
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <p className={styles.privacy}>
        <Icon name="visibility_off" size="1rem" />
        {PRIVACY_LINE}
      </p>
    </section>
  );
}
