"""Average-linkage groups from condensed pairwise distances."""
import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage


def average_linkage_labels(distances, count, similarity_cutoff):
    if count < 2:
        return np.ones(count, dtype=np.intp)
    tree = linkage(distances, method='average')
    return fcluster(tree, 1 - similarity_cutoff, criterion='distance')
