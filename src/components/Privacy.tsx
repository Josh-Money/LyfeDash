// Plain-English privacy policy, reachable signed out and signed in at #/privacy.
export function Privacy() {
  return (
    <main data-testid="privacy" className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-24 min-[720px]:pb-8">
      <article className="card">
        <h2 id="privacy-h">Privacy policy</h2>
        <h3>What we store</h3>
        <p className="mb-3">Your Hevy username and profile picture, your workouts and routines, and the access tokens Hevy gives us so we can read them. We also keep what Muscle Mites works out from them: XP, levels, Gains, routine changes and your settings.</p>
        <h3>Why</h3>
        <p className="mb-3">To show your progress, work out your next targets, and update your routines when you earn it. The tokens let us do that without asking you to sign in each time.</p>
        <h3>Who sees it</h3>
        <p className="mb-3">Only you. We do not sell your data and we do not share it with anyone.</p>
        <h3>Deleting it</h3>
        <p className="mb-3">Open Settings, then Delete account. Everything we hold about you is removed. You can also disconnect Muscle Mites in Hevy under Profile settings, then Apps and AI plugins.</p>
        <a className="btn btn-primary" href="#/">Back</a>
      </article>
    </main>
  );
}
