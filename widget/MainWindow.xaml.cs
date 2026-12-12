using System;
using System.Windows;
using System.Windows.Media;

namespace SpecWeftWidget
{
    public partial class MainWindow : Window
    {
        private string _currentStatus = "Idle";
        private int _currentProgress = 0;
        private string _currentTask = "";

        public MainWindow()
        {
            InitializeComponent();
            // Set up translucent background color key
            this.Source = null; // Will use non-client area handling
            this.Loaded += MainWindow_Loaded;
        }

        private void MainWindow_Loaded(object sender, RoutedEventArgs e)
        {
            // Make the background color transparent (fuchsia key)
            this.Background = Brushes.Fuchsia;
            this.Focusable = true;
            this.Activate();

            // Enable click-through for non-interactive area
            // This allows clicks to pass through to desktop
            var hwnd = new System.Windows.Interop.WindowInteropHelper(this).Handle;
            var exStyle = (long)GetWindowLongPtr(hwnd, -20 /*GWL_EXSTYLE*/);
            SetWindowLongPtr(hwnd, -20 /*GWL_EXSTYLE*/, exStyle | 0x00000020 /*WS_EX_LAYERED*/ | 0x00080000 /*WS_EX_TRANSPARENT*/);

            // Start timer to update status
            var timer = new System.Windows.Threading.DispatcherTimer();
            timer.Interval = TimeSpan.FromSeconds(1);
            timer.Tick += Timer_Tick;
            timer.Start();
        }

        private void Timer_Tick(object sender, EventArgs e)
        {
            UpdateDisplay();
        }

        private void UpdateDisplay()
        {
            // Check for SpecWeft task status and update widget
            try
            {
                // Try to read from SpecWeft persistence or status
                // For now, show placeholder based on common states
                string status = GetSpecWeftStatus();
                string progress = GetSpecWeftProgress();
                string task = GetSpecWeftTaskName();

                StatusText.Text = status;
                ProgressText.Text = progress;
                TaskText.Text = task != "" ? task : "No task active";

                // Update background color based on status
                switch (status.ToLower())
                {
                    case "implementing":
                    case "verifying":
                        this.Background = new SolidColorBrush(Color.FromArgb(200, 0, 128, 255)); // Blue
                        break;
                    case "completed":
                        this.Background = new SolidColorBrush(Color.FromArgb(200, 0, 180, 0)); // Green
                        break;
                    case "failed":
                    case "error":
                        this.Background = new SolidColorBrush(Color.FromArgb(200, 200, 50, 50)); // Red
                        break;
                    default:
                        this.Background = new SolidColorBrush(Color.FromArgb(200, 22, 35, 62)); // Dark navy
                        break;
                }
            }
            catch
            {
                StatusText.Text = "Checking...";
                ProgressText.Text = "--";
                TaskText.Text = "Connecting to SpecWeft...";
                this.Background = new SolidColorBrush(Color.FromArgb(200, 22, 35, 62));
            }
        }

        private string GetSpecWeftStatus()
        {
            // Try to check SpecWeft task status
            // This is a placeholder - in real implementation would check the orchestrator
            return _currentStatus;
        }

        private string GetSpecWeftProgress()
        {
            return _currentProgress + "%";
        }

        private string GetSpecWeftTaskName()
        {
            return _currentTask;
        }

        // P/Invoke for layered window handling
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern int GetWindowLongPtr(IntPtr hWnd, int nIndex);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern int SetWindowLongPtr(IntPtr hWnd, int nIndex, long dwNewLong);

        public void SetStatus(string status, int progress, string task)
        {
            _currentStatus = status;
            _currentProgress = progress;
            _currentTask = task;
            Dispatcher.Invoke(() => UpdateDisplay());
        }
    }
}\n
