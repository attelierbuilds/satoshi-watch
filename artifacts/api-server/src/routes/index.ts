import { Router, type IRouter } from "express";
import healthRouter from "./health";
import btcRouter from "./btc";
import syncRouter from "./sync";
import legalRouter from "./legal";
import stripeRouter from "./stripe";
import storeRouter from "./store";
import proRouter from "./pro";
import funnelRouter from "./funnel";

const router: IRouter = Router();

router.use(healthRouter);
router.use(btcRouter);
router.use(syncRouter);
router.use(legalRouter);
router.use(stripeRouter);
router.use(storeRouter);
router.use(proRouter);
router.use(funnelRouter);

export default router;
