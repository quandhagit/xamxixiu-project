export function afterNextPaint(onPaint: () => void): () => void {
  let inner = 0;
  const outer = requestAnimationFrame(() => {
    inner = requestAnimationFrame(onPaint);
  });
  return () => {
    cancelAnimationFrame(outer);
    cancelAnimationFrame(inner);
  };
}

export function timelineBusyLabel(state: {
  loading: boolean;
  replacing: boolean;
  warming: boolean;
}): string | undefined {
  if (state.loading) {
    return "Đang tạo timeline...";
  }
  if (state.replacing) {
    return "Đang cập nhật timeline...";
  }
  if (state.warming) {
    return "Đang mở timeline...";
  }
  return undefined;
}
