interface SignInPromptProps {
  onCancel: () => void;
  onSignIn: () => void;
}
export default function SignInPrompt({ onCancel, onSignIn }: SignInPromptProps) {
  return (
    <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/30" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className="w-[320px] rounded-xl bg-white p-6 text-center shadow-[0_4px_20px_rgba(0,0,0,0.2)]" role="dialog" aria-modal="true" aria-labelledby="qroute-signin-title">
        <h2 id="qroute-signin-title" className="text-[18px] font-semibold text-gray-900">Sign in to access this</h2>
        <p className="mt-2 text-[12px] leading-relaxed text-gray-600">Please log in or sign in to your QRoute account to access this feature.</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onCancel} className="h-9 flex-1 rounded-[6px] border border-gray-300 bg-white text-[11px] font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
          <button type="button" onClick={onSignIn} className="h-9 flex-1 rounded-[6px] bg-[#6355F5] text-[11px] font-medium text-white hover:bg-[#5547E8]">Sign In</button>
        </div>
      </div>
    </div>
  );
}
