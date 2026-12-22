export function observeXRSession(xr, { restorePreview, onEnd, onVisibility }) {
  let unobserve;
  xr.addEventListener('sessionend', () => {
    unobserve?.();
    restorePreview();
    onEnd();
  });

  return (session) => {
    unobserve?.();
    const onChange = () => onVisibility(session.visibilityState === 'visible-blurred' || session.visibilityState === 'hidden');
    const detach = () => {
      session.removeEventListener('visibilitychange', onChange);
      if (unobserve === detach) unobserve = undefined;
    };
    unobserve = detach;
    session.addEventListener('visibilitychange', onChange);
    onChange();
    return detach;
  };
}
