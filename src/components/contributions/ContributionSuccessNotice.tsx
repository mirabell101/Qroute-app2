
interface ContributionSuccessNoticeProps {
  message: string;
  onDismiss: () => void;
}

export default function ContributionSuccessNotice({
  message,
  onDismiss,
}: ContributionSuccessNoticeProps) {
  if (!message) {
    return null;
  }

  return (
    <div className="fixed bottom-5 right-5 z-[9000] max-w-sm rounded-xl bg-[#12395A] px-4 py-3 text-sm text-white shadow-xl">
      <div className="flex items-start gap-3">
        <p>{message}</p>

        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="shrink-0 text-lg leading-none text-white/80 hover:text-white"
        >
          ×
        </button>
      </div>
    </div>
  );
}
