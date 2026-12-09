import { Composition } from 'remotion'
import { Startup } from './Startup'
import { AppIcon } from './AppIcon'

export const Root = () => (
  <>
    <Composition id="StartupCalm" component={Startup} durationInFrames={120} fps={30} width={1920} height={1080} defaultProps={{ speed: 1 }} />
    <Composition id="StartupFast" component={Startup} durationInFrames={60} fps={30} width={1920} height={1080} defaultProps={{ speed: 2 }} />
    <Composition id="AppIcon" component={AppIcon} durationInFrames={1} fps={30} width={1024} height={1024} />
  </>
)
