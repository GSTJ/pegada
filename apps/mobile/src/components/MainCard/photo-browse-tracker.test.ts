import { createPhotoBrowseTracker } from "./photo-browse-tracker";

describe("createPhotoBrowseTracker", () => {
  it("reports an index the first time it is shown", () => {
    const onBrowsed = jest.fn();
    const visit = createPhotoBrowseTracker(0, onBrowsed);

    visit(1);
    visit(2);

    expect(onBrowsed.mock.calls).toStrictEqual([[1], [2]]);
  });

  it("does not report the same index twice", () => {
    const onBrowsed = jest.fn();
    const visit = createPhotoBrowseTracker(0, onBrowsed);

    visit(1);
    visit(0);
    visit(1);

    expect(onBrowsed).toHaveBeenCalledTimes(1);
    expect(onBrowsed).toHaveBeenCalledWith(1);
  });
});
