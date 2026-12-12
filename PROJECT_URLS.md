# CampusConnect project URLs

Only URLs that were actually verified are marked verified. No production
backend API URL has been obtained.

| Service | URL | Status |
| --- | --- | --- |
| Local frontend | `http://localhost:5173/` | Verified serving the React app during this session |
| Local backend API | `http://localhost:5000/api` | Configured by the development default; backend was not running |
| Vercel production frontend | [https://client-xi-six-84.vercel.app](https://client-xi-six-84.vercel.app) | Deployed; landing page, assets, and SPA route refreshes verified |
| Production backend API | Not provided | No production URL available |

The frontend's production API integration is not configured until a backend
production URL is supplied. See [DEPLOYMENT.md](./DEPLOYMENT.md).

The existing Vercel deployment predates the current pre-registration OTP
changes. The updated OTP frontend has not been deployed; the deployment also
has no production API base URL configured.
