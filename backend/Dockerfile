# syntax=docker/dockerfile:1

# ── Build liblouis (Braille back-translation) ────────────────────────────────
# liblouis is a system dependency, not a PyPI package. Pinning the version keeps
# translation output reproducible across Hugging Face rebuilds and gives us the
# current Arabic/French/UEB tables (Debian's packaged version is older).
FROM python:3.10-slim AS liblouis-builder

ARG LIBLOUIS_VERSION=3.40.0

RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential \
        m4 \
        pkg-config \
        ca-certificates \
        curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src

RUN curl -fsSL \
        "https://github.com/liblouis/liblouis/releases/download/v${LIBLOUIS_VERSION}/liblouis-${LIBLOUIS_VERSION}.tar.gz" \
        -o liblouis.tar.gz \
    && tar -xzf liblouis.tar.gz \
    && cd "liblouis-${LIBLOUIS_VERSION}" \
    && ./configure --prefix=/usr --libdir=/usr/lib --without-yaml \
    && make SHELL=/bin/bash -j"$(nproc)" \
    && make SHELL=/bin/bash install \
    && ldconfig \
    && cp COPYING.LESSER /src/COPYING.LESSER

# Build the pure-Python ctypes bindings against the just-installed library.
# (configure substitutes the correct SONAME into python/louis/__init__.py.in)
RUN python -m pip install --no-cache-dir --target=/louis-py \
        "./liblouis-${LIBLOUIS_VERSION}/python"
RUN PYTHONPATH=/louis-py python -c "import louis; print('liblouis', louis.version())"

# ── Runtime image ────────────────────────────────────────────────────────────
FROM python:3.10-slim

# Set the working directory
WORKDIR /code

# Copy the requirements file into the container
COPY ./requirements.txt /code/requirements.txt

# Install dependencies (CPU PyTorch is specified in requirements.txt)
RUN pip install --no-cache-dir --upgrade -r /code/requirements.txt

# Install the pinned liblouis native library, tables and Python bindings.
COPY --from=liblouis-builder /usr/lib/liblouis.so* /usr/lib/
COPY --from=liblouis-builder /usr/share/liblouis/tables /usr/share/liblouis/tables
COPY --from=liblouis-builder /louis-py/louis /usr/local/lib/python3.10/site-packages/louis
COPY --from=liblouis-builder /src/COPYING.LESSER /usr/share/doc/liblouis/COPYING.LESSER
RUN ldconfig
RUN python -c "import louis; print('liblouis', louis.version())"

# Make sure liblouis only sees the pinned tables that ship with the image.
ENV LOUIS_TABLEPATH=/usr/share/liblouis/tables \
    TRANSLATION_ENGINE=auto

# Create a non-root user (Hugging Face Spaces requirement)
RUN useradd -m -u 1000 user

# Switch to the non-root user
USER user

# Set home to the user's home directory
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH

# Change the working directory to the user's home directory
WORKDIR $HOME/app

# Copy the rest of the application code
COPY --chown=user . $HOME/app

# Expose port 7860 (Hugging Face default)
EXPOSE 7860

# Command to run the application
# python -u: unbuffered stdout so logs appear immediately in HF
# app.py runs the @spaces.GPU probe required for ZeroGPU detection and starts
# the FastAPI app on port 7860.
CMD ["python", "-u", "app.py"]
