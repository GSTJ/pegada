import { all } from "redux-saga/effects";

import lastSessionSaga from "./last-session";
import listSaga from "./list";
import swipeSaga from "./swipe";

export default all([listSaga, swipeSaga, lastSessionSaga]);
