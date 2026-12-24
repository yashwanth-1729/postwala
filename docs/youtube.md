# Connect YouTube

About ten minutes. Use a Google project of its own, so nothing else you run is touched.

1. Log in with the Google account that owns your channel and open [console.cloud.google.com/projectcreate](https://console.cloud.google.com/projectcreate). Any name works.
2. Search for **YouTube Data API v3** and press **Enable**.
3. Open **Google Auth Platform**, choose **External**, and fill in a name and your email.
4. Under **Branding**, fill in a home page and a privacy policy page, add your site under **Authorized domains**, and press **Save**. Google asks for these before it lets you publish.
5. Under **Audience**, press **Publish app**. Do not skip this: while the app is in "Testing", Google logs Postwala out every 7 days.
6. Under **Clients**, press **Create client**, choose **Web application**, and add this redirect address:

   ```text
   https://YOUR-SITE/api/social/callback/youtube
   ```

7. Copy the **Client ID** into `YOUTUBE_CLIENT_ID` and the **Client secret** into `YOUTUBE_CLIENT_SECRET`.
8. Deploy again, then press **Connect** in Postwala.

Google shows "Google hasn't verified this app". That is normal for a tool only you use: press **Advanced**, then continue, and tick both YouTube boxes.

Postwala asks for two things: to upload videos, and to read your channel's name and numbers. It cannot delete anything.
