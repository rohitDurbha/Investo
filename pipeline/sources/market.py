"""Market data container shared by every source."""

from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd


@dataclass
class MarketData:
    close: pd.DataFrame  # trading dates x tickers, split adjusted close
    volume: pd.DataFrame
    dividends: dict[str, pd.Series] = field(default_factory=dict)  # ex date -> cash per share
    splits: dict[str, pd.Series] = field(default_factory=dict)
    source: dict[str, str] = field(default_factory=dict)  # ticker -> provider
    curve: pd.DataFrame | None = None  # trading dates x tenor labels, percent
    curve_source: str = ""
    notes: list[str] = field(default_factory=list)

    @property
    def dates(self) -> pd.DatetimeIndex:
        return self.close.index

    def align_curve(self) -> None:
        """Forward fill the curve onto trading dates (bond market holidays differ)."""
        if self.curve is None:
            return
        idx = self.close.index.union(self.curve.index)
        self.curve = self.curve.reindex(idx).sort_index().ffill().bfill().reindex(self.close.index)
