# A stand-in for the server: Ubuntu 24.04 with systemd, and only what a new Lightsail instance already has.
# Everything else is installed by the steps in DEPLOYMENT.md, which rehearse.sh runs as they are written.
FROM ubuntu:24.04

ENV container=docker
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus sudo ca-certificates curl gnupg git openssl python3 unzip iproute2 procps tzdata \
    && rm -rf /var/lib/apt/lists/*
# The Docker image stops packages from starting their services. A real server does not.
RUN rm -f /usr/sbin/policy-rc.d
RUN echo 'ubuntu ALL=(ALL) NOPASSWD:ALL' >/etc/sudoers.d/ubuntu && chmod 440 /etc/sudoers.d/ubuntu
# The documented address of the code leads to the local copy. Nothing is fetched from GitHub.
RUN git config --system url./origin.git.insteadOf https://github.com/bbhide/navispaces.git \
    && git config --system safe.directory /origin.git
# In place of the editor, the snap store and swap, which a container does not have.
COPY stubs/ /usr/local/bin/
RUN chmod 755 /usr/local/bin/nano /usr/local/bin/snap /usr/local/bin/swapon

STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
