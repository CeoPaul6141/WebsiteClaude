import { Router, type IRouter } from "express";
import healthRouter from "./health";
import postalRouter from "./postal";

const router: IRouter = Router();

router.use(healthRouter);
router.use(postalRouter);

export default router;
