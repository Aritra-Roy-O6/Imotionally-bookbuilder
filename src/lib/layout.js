export function boxToPercent(boxPt, canvas) {
  return {
    x: (boxPt.x / canvas.widthPt) * 100,
    y: (boxPt.y / canvas.heightPt) * 100,
    w: (boxPt.w / canvas.widthPt) * 100,
    h: (boxPt.h / canvas.heightPt) * 100,
  };
}

export function fontSizeCqw(sizePt, canvas) {
  return (sizePt / canvas.widthPt) * 100;
}

export function lineHeightRatio(line) {
  return line.lineHeightPt / line.sizePt;
}

export function placementStyle(line, canvas) {
  const box = boxToPercent(line.boxPt, canvas);
  const align = {
    left: "flex-start",
    center: "center",
    right: "flex-end",
  };
  const valign = {
    top: "flex-start",
    middle: "center",
    bottom: "flex-end",
  };

  return {
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.w}%`,
    height: `${box.h}%`,
    justifyContent: align[line.align],
    alignItems: valign[line.valign],
    textAlign: line.align,
    color: line.color,
    fontSize: `${fontSizeCqw(line.sizePt, canvas)}cqw`,
    lineHeight: lineHeightRatio(line),
    whiteSpace: "pre",
  };
}
